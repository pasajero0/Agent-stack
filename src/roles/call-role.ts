/** `callRole` for Claude Code: the kind of call follows `writes`; a call with no answer is made once more. */
import { callClaude } from "../adapters/claude/claude.js";
import type { CallCommands, CallIo, CallSpec, Model } from "../adapters/claude/types.js";
import { loadRunnerConfig, type RunnerConfig } from "../switchboard/run-config.js";
import type { CallOutcome } from "../adapters/claude/types-call.js";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { writesCode } from "../switchboard/rules.js";
import { ownerMark } from "../guards/machine.js";
import type { CallInfo, Deps, RoleAnswer, RoleRequest, Tokens } from "../runner/types.js";
import { dollarsOf, LEAST_LEFT_UNITS, unitsOf } from "../shared/money.js";
import { interpret } from "./answer.js";
import { roleSchemas, validateOutput, type AnswerRole } from "./answer-schemas.js";
import { taskDiff } from "./diff.js";
import { asModel, roleProblems } from "./problems.js";
import { readerPrompt, writerPrompt } from "./prompt.js";
import { sumTokens, tokensOfCall, tracer, type Seen } from "./trace.js";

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

function specOf(request: RoleRequest, cfg: RunnerConfig): { spec: CallSpec & { role: AnswerRole }; commands: CallCommands } {
  const { model, effort } = chosen(request);
  const base = { model, maxTurns: cfg.maxTurns, budgetUsd: request.money === undefined ? null : dollarsOf(request.money.leftUnits) };
  const commands: CallCommands = {
    test: cfg.commands.test,
    lint: cfg.commands.lint,
    verify: request.task.verify,
    // A role that writes no code has no test to run: it gets no test-file command.
    ...(cfg.commands.testFile === undefined || !writesCode(request.role) ? {} : { testFile: cfg.commands.testFile }),
    testGlobs: writesCode(request.role) ? cfg.testGlobs : [],
  };
  const schema = (kind: AnswerRole): Record<string, unknown> => {
    const { type, required, properties } = roleSchemas[kind];
    return { type, required, properties };
  };
  const spec: CallSpec & { role: AnswerRole } =
    request.role.writes.length > 0
      ? { ...base, role: "implement", schema: schema("implement"), commands, ...(effort === undefined ? {} : { effort }) }
      : { ...base, role: "review", schema: schema("review") };
  return { spec, commands };
}

/** The sum of a number per call; null when any call has none, so a partial sum never looks like a known one. */
function sum(parts: (number | null)[]): number | null {
  return parts.every((p) => p !== null) ? parts.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
}

/** The turns of one call. The adapter gives 0 for a call that was killed (with an unknown cost): that is unknown, not 0. */
function turnsOf(o: CallOutcome): number | null {
  if (!("turns" in o)) return null;
  return o.turns === 0 && o.costUsd === null ? null : o.turns;
}

/** What the calls of one step say about themselves. */
function callInfo(spec: CallSpec, outcomes: CallOutcome[], seen: Seen, warnings: string[]): CallInfo {
  return {
    model: spec.model,
    effort: spec.effort ?? null,
    turns: sum(outcomes.map(turnsOf)),
    calls: outcomes.length,
    costUsd: sum(outcomes.map((o) => o.costUsd)),
    tools: seen.tools,
    skillCalls: seen.tools["Skill"] ?? 0,
    denials: sum(outcomes.map((o) => (o.kind === "ok" ? o.denials.length : null))),
    tokens: sumTokens(seen.tokens),
    warnings,
  };
}

/** What the calls made so far cost, in money units; a call with no cost counts as `unknownUnits`. */
const spentBy = (outcomes: CallOutcome[], unknownUnits: number): number => outcomes.reduce((a, o) => a + (o.costUsd === null ? unknownUnits : unitsOf(o.costUsd)), 0);

/** The spec of call `n`, with what is left for it; or why it does not start: a second call starts only with 100 units or more left. */
function callPlan(request: RoleRequest, spec: CallSpec, outcomes: CallOutcome[]): { spec: CallSpec; end: string | null } {
  if (request.money === undefined) return { spec, end: null };
  const left = request.money.leftUnits - spentBy(outcomes, request.money.unknownUnits);
  const end = outcomes.length > 0 && left < LEAST_LEFT_UNITS ? `the second call of the step "${request.step}" did not start` : null;
  return { spec: { ...spec, budgetUsd: dollarsOf(left) }, end };
}

/** A call that was aborted, or that Claude Code ended at the money limit, is not made again. */
function earlyEnd(o: CallOutcome, step: string, call: CallInfo): RoleAnswer | null {
  if (o.kind === "aborted") return { kind: "aborted", reason: o.message, call };
  return o.kind === "budget" ? { kind: "cost-limit", reason: `Claude Code ended the call of the step "${step}" at the limit`, call } : null;
}

/** A note when the role called `Skill` fewer times than roles.json names skills; none when it did enough. */
function skillNotes(name: string, skills: string[] | undefined, called: number): string[] {
  const named = skills ?? [];
  if (called >= named.length) return [];
  return [`the role "${name}" must use ${named.length} skill${named.length === 1 ? "" : "s"} (${named.join(", ")}) but called ${called}`];
}

/** The report of a writer, only when there is one: the runner keeps it for the reviewer. */
const reportOf = (said: { report: string | null }): { report?: string } => (said.report === null ? {} : { report: said.report });

/** The questions of a role, only when it asked some. */
const questionsOf = (said: { questions: string[] }): { questions?: string[] } => (said.questions.length > 0 ? { questions: said.questions } : {});

/** The highest number of a record in `calls/` (`<number>-<role>.json`); 0 when there is none. A run that goes on after a stop numbers on from it. */
function highestCall(callsDir: string): number {
  try {
    return Math.max(0, ...readdirSync(callsDir).map((name) => Number(/^(\d+)-/.exec(name)?.[1] ?? 0)));
  } catch {
    return 0;
  }
}

export function claudeRoles(opts: RolesOptions): Deps {
  let callNo = highestCall(opts.callsDir);
  /** The trace sits beside `calls/`, in the folder of the run. */
  let lastReport = "";
  const traced = tracer(join(dirname(opts.callsDir), "trace.jsonl"));

  const ioOf = (request: RoleRequest, cfg: RunnerConfig, prompt: string, kind: AnswerRole): CallIo => ({
    cwd: opts.projectDir,
    prompt,
    runId: opts.runId,
    owner: ownerMark(opts.runId),
    callsDir: opts.callsDir,
    callNo: ++callNo,
    timeoutMs: cfg.stepTimeoutMin * 60_000,
    quietMs: cfg.quietTimeoutMin * 60_000,
    validate: (v) => validateOutput(kind, v),
    ...(opts.env ? { env: opts.env } : {}),
    ...(request.signal ? { signal: request.signal } : {}),
    ...(request.wall ? { wall: request.wall } : {}),
  });

  /** The prompt of a writer, or of a reader with the diff and the report of the last writer (the cycle gives it in the request: from the state of the run after a resume; the closure is for a caller that gives none, as the tests of the roles). */
  const promptOf = (request: RoleRequest, retry: string[], commands: CallCommands): string => {
    const facts = { dir: opts.projectDir, request, retry };
    if (request.role.writes.length > 0) return writerPrompt({ ...facts, commands });
    return readerPrompt({ ...facts, diff: taskDiff(opts.projectDir, request.base, request.fromReviewBase === true), report: request.report ?? lastReport });
  };

  async function callRole(request: RoleRequest): Promise<RoleAnswer> {
    const writer = request.role.writes.length > 0;
    const cfg = loadRunnerConfig(opts.projectDir);
    const { spec, commands } = specOf(request, cfg);
    const hasVerify = request.task.verify.trim() !== "";
    const reasons: string[] = [];
    const outcomes: CallOutcome[] = [];
    const seen: Seen = { tools: {}, tokens: [] };
    const notes: string[] = [];
    const who = { step: request.step, attempt: request.attempt, role: request.name };
    for (let n = 1; n <= CALLS; n++) {
      if (request.signal?.aborted === true) return { kind: "aborted", reason: "aborted before the call", call: callInfo(spec, outcomes, seen, notes) };
      const plan = callPlan(request, spec, outcomes);
      if (plan.end !== null) return { kind: "cost-limit", reason: plan.end, call: callInfo(spec, outcomes, seen, notes) };
      const base = ioOf(request, cfg, promptOf(request, reasons, commands), spec.role);
      const io = { ...base, onTool: traced(who, { call: n, callNo: base.callNo }, seen, notes) };
      const o = await callClaude(plan.spec, io);
      outcomes.push(o);
      seen.tokens.push(tokensOfCall(opts.callsDir, io.callNo, spec.role));
      const early = earlyEnd(o, request.step, callInfo(spec, outcomes, seen, notes));
      if (early !== null) return early;
      const said = o.kind === "ok" ? interpret(writer, o.output, hasVerify) : `${o.kind}: ${o.message}`;
      if (typeof said === "string") {
        reasons.push(said);
        continue;
      }
      lastReport = said.report ?? lastReport;
      const unused = skillNotes(request.name, request.role.skills, seen.tools["Skill"] ?? 0);
      return { ...said.answer, ...questionsOf(said), ...reportOf(said), call: callInfo(spec, outcomes, seen, [...notes, ...said.warnings, ...unused]) };
    }
    return { kind: "blocked", reason: `the role "${request.name}" gave no answer in ${CALLS} calls: ${reasons.join("; ")}`, call: callInfo(spec, outcomes, seen, notes) };
  }

  return { callRole, checkRole: (name, role, file) => roleProblems(opts.projectDir, name, role, { file, env: opts.env }) };
}
