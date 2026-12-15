/** `callRole` for Claude Code: the kind of call follows `writes`; a call with no answer is made once more. */
import { callClaude } from "../../run/adapters/claude/claude.js";
import type { CallCommands, CallIo, CallSpec, Model } from "../../run/adapters/claude/types.js";
import { ownerValue } from "../../run/adapters/process/leftovers.js";
import { loadRunConfig } from "../../run/core/config/config.js";
import { roleSchemas, validateOutput } from "../../run/core/rules/schemas.js";
import type { RunConfig } from "../../run/core/types/types-modules.js";
import type { CallOutcome } from "../../run/core/types/types-call.js";
import type { CallInfo, Deps, RoleAnswer, RoleRequest } from "../task-cycle/types.js";
import { interpret } from "./answer.js";
import { taskDiff } from "./diff.js";
import { asModel, roleProblems } from "./problems.js";
import { readerPrompt, writerPrompt } from "./prompt.js";

export interface RolesOptions {
  projectDir: string;
  /** The mark of the run: the child gets it as AGENT_STACK_RUN. */
  runId: string;
  /** Where the raw record of each call goes. */
  callsDir: string;
  /** Extra environment of the child; also where AGENT_STACK_CLAUDE is read. */
  env?: Record<string, string>;
}

/** A call that gave no answer is made once more, with the reason in the prompt. */
const CALLS = 2;

/** What the call asks of the model: from roles.json, and from `onRetry` after the first attempt. */
function chosen(request: RoleRequest): { model: Model; effort: string | undefined } {
  const { role } = request;
  const retry = request.attempt > 1 ? role.onRetry : undefined;
  return { model: asModel(retry?.model ?? role.model), effort: role.writes.length > 0 ? (retry?.effort ?? role.effort) : undefined };
}

function specOf(request: RoleRequest, cfg: RunConfig): { spec: CallSpec; commands: CallCommands } {
  const { model, effort } = chosen(request);
  const base = { model, maxTurns: cfg.maxTurns, budgetUsd: null };
  const commands: CallCommands = {
    test: cfg.commands.test,
    lint: cfg.commands.lint,
    verify: request.task.verify,
    ...(cfg.commands.testFile === undefined ? {} : { testFile: cfg.commands.testFile }),
    testGlobs: cfg.testGlobs,
  };
  const schema = (kind: "implement" | "review"): Record<string, unknown> => {
    const { type, required, properties } = roleSchemas[kind];
    return { type, required, properties };
  };
  const spec: CallSpec =
    request.role.writes.length > 0
      ? { ...base, role: "implement", schema: schema("implement"), commands, ...(effort === undefined ? {} : { effort }) }
      : { ...base, role: "review", schema: schema("review") };
  return { spec, commands };
}

/** The sum of a number per call; null when any call has none, so a partial sum never looks like a known one. */
function sum(parts: (number | null)[]): number | null {
  return parts.every((p) => p !== null) ? parts.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
}

/** What the calls of one step say about themselves. */
function callInfo(spec: CallSpec, outcomes: CallOutcome[], warnings: string[]): CallInfo {
  return {
    model: spec.model,
    effort: spec.effort ?? null,
    turns: sum(outcomes.map((o) => ("turns" in o ? o.turns : null))),
    calls: outcomes.length,
    costUsd: sum(outcomes.map((o) => o.costUsd)),
    warnings,
  };
}

export function claudeRoles(opts: RolesOptions): Deps {
  let callNo = 0;
  let lastReport = "";

  const ioOf = (request: RoleRequest, cfg: RunConfig, prompt: string, kind: CallSpec["role"]): CallIo => ({
    cwd: opts.projectDir,
    prompt,
    runId: opts.runId,
    owner: ownerValue(process.env["AGENT_STACK_OWNER"], opts.runId, process.pid),
    callsDir: opts.callsDir,
    callNo: ++callNo,
    timeoutMs: cfg.stepTimeoutMin * 60_000,
    quietMs: cfg.quietTimeoutMin * 60_000,
    validate: (v) => validateOutput(kind, v),
    ...(opts.env ? { env: opts.env } : {}),
    ...(request.signal ? { signal: request.signal } : {}),
  });

  async function callRole(request: RoleRequest): Promise<RoleAnswer> {
    const writer = request.role.writes.length > 0;
    const cfg = loadRunConfig(opts.projectDir);
    const { spec, commands } = specOf(request, cfg);
    const hasVerify = request.task.verify.trim() !== "";
    const reasons: string[] = [];
    const outcomes: CallOutcome[] = [];
    for (let n = 1; n <= CALLS; n++) {
      if (request.signal?.aborted === true) return { kind: "aborted", reason: "aborted before the call", call: callInfo(spec, outcomes, []) };
      const facts = { dir: opts.projectDir, request, retry: reasons };
      const prompt = writer ? writerPrompt({ ...facts, commands }) : readerPrompt({ ...facts, diff: taskDiff(opts.projectDir, request.base), report: lastReport });
      const o = await callClaude(spec, ioOf(request, cfg, prompt, spec.role));
      outcomes.push(o);
      if (o.kind === "aborted") return { kind: "aborted", reason: o.message, call: callInfo(spec, outcomes, []) };
      const said = o.kind === "ok" ? interpret(writer, o.output, hasVerify) : `${o.kind}: ${o.message}`;
      if (typeof said === "string") {
        reasons.push(said);
        continue;
      }
      lastReport = said.report ?? lastReport;
      return { ...said.answer, call: callInfo(spec, outcomes, said.warnings) };
    }
    return { kind: "blocked", reason: `the role "${request.name}" gave no answer in ${CALLS} calls: ${reasons.join("; ")}`, call: callInfo(spec, outcomes, []) };
  }

  return { callRole, checkRole: (name, role) => roleProblems(opts.projectDir, name, role, opts.env) };
}
