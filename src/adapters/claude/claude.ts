/**
 * Starting Claude Code for one role and classifying how the call ended. The arguments, the result parsing and the
 * types are in `model/`.
 * Spec: docs/specs/v04/SPEC.md — "How Claude Code is invoked" and the result fields, AC-2, AC-35..38, AC-58.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { execa } from "execa";
import { lineSplitter, toolLines } from "./stream-lines.js";
import { BASH_STAYS_IN_PROJECT, buildArgs, callScope, PROJECT_ONLY_ENV } from "./args.js";
import { LOOP_REPEATS, parseResult, trackBash, trackRepeat, type RepeatState } from "./result.js";
import { classify, statsKind } from "./call-result.js";
import type { CallOutcome } from "./types-call.js";
import type { CallIo, CallSpec } from "./types.js";
import { insideOuterSandbox, NO_TOKEN_MESSAGE, outerSandboxEnv } from "../process/outer-sandbox.js";
import { trackGroup } from "../process/process-group.js";
import { roleEnv, wallArgv, type Wall } from "../process/wall.js";

type Launch = { file: string; argv: string[]; env: { env: Record<string, string>; extendEnv?: false } };

/** The launch inside the wall: the tool, the role wall file, then `claude`; the environment is the wall's, and execa adds no `process.env`. */
function walledLaunch(spec: CallSpec, io: CallIo & { wall: Wall }, bin: string, own: Record<string, string>): Launch {
  const args = buildArgs(spec, { ...callScope(io.cwd, io.home ?? homedir(), io.wall.configDir), outerSandbox: true });
  const [file = bin, ...argv] = wallArgv(io.wall, io.wall.roleFile(io.cwd), [bin, ...args]);
  return { file, argv, env: { env: roleEnv(io.wall, { ...io.env, ...own }), extendEnv: false } };
}

/**
 * What to start: the binary and its argv, and the environment. Without a wall it is `claude` with today's argv. Inside the
 * wall it is the tool with the role wall file, the login and the config folder are the wall's own (the token logic of the
 * outer sandbox is not used), and the child gets the environment of the wall only. Null when the outer sandbox has no token.
 */
function launchOf(spec: CallSpec, io: CallIo, bin: string): Launch | null {
  const own = { ...PROJECT_ONLY_ENV, ...BASH_STAYS_IN_PROJECT, AGENT_STACK_RUN: io.runId, AGENT_STACK_OWNER: io.owner };
  if (io.wall !== undefined) return walledLaunch(spec, { ...io, wall: io.wall }, bin, own);
  const merged = { ...process.env, ...io.env };
  const outerSandbox = io.outerSandbox ?? insideOuterSandbox(merged);
  const home = io.home ?? homedir();
  const tokenEnv = outerSandbox ? outerSandboxEnv(merged, home) : {};
  if (tokenEnv === null) return null;
  const configDir = io.env?.["CLAUDE_CONFIG_DIR"] ?? process.env["CLAUDE_CONFIG_DIR"];
  const args = buildArgs(spec, { ...callScope(io.cwd, home, configDir), ...(outerSandbox ? { outerSandbox } : {}) });
  return { file: bin, argv: args, env: { env: { ...io.env, ...tokenEnv, ...own } } };
}

/**
 * Runs one Claude call: prompt on stdin, `AGENT_STACK_RUN` and `AGENT_STACK_OWNER` set; records `calls/<n>-<role>.json`.
 * The child runs detached in its own process group. After `timeoutMs`, or when `io.signal` aborts, the
 * whole group is killed, so tools the call started (test runners, servers) die with it. When the call ends in
 * any way, what is left of the group is killed too (defect 49); a process that left the group (its own
 * session, such as a daemon or a tool that calls setsid) is not reached.
 */
export async function callClaude(spec: CallSpec, io: CallIo): Promise<CallOutcome> {
  const bin = io.env?.["AGENT_STACK_CLAUDE"] ?? process.env["AGENT_STACK_CLAUDE"] ?? "claude";
  const launch = launchOf(spec, io, bin);
  if (launch === null) return { kind: "infra", message: NO_TOKEN_MESSAGE, costUsd: null };
  const sub = execa(launch.file, launch.argv, {
    cwd: io.cwd,
    input: io.prompt,
    ...launch.env,
    detached: true,
    reject: false,
    stripFinalNewline: false,
  });
  if (sub.pid !== undefined) io.onSpawn?.(sub.pid);
  // Q1: when the last stdout data came, and the Bash tools the role started that have no result yet.
  let lastOutAt = Date.now();
  const openBash = new Set<string>();
  const repeat: RepeatState = { key: null, count: 0 };
  const loops: { tool: string; repeats: number }[] = [];
  const lines = lineSplitter();
  const decoder = new TextDecoder();
  const show = (line: string): void => {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      return; // not JSON: skip
    }
    trackBash(event, openBash);
    if (spec.role === "implement") {
      for (const name of trackRepeat(event, repeat)) {
        const line = `   warning: the implement role made the same ${name} call ${LOOP_REPEATS} times in a row`;
        loops.push({ tool: name, repeats: LOOP_REPEATS });
        io.onLoop?.(line);
      }
    }
    // AC-78: one line per tool the role starts, while it runs.
    if (io.onTool) for (const l of toolLines(event)) io.onTool(l);
  };
  sub.stdout?.on("data", (chunk: Buffer) => {
    lastOutAt = Date.now();
    for (const line of lines.push(decoder.decode(chunk, { stream: true }))) show(line);
  });
  const group = trackGroup(sub.pid);
  let stopped: "timeout" | "aborted" | "quiet" | null = null;
  let quietSec = 0;
  const stop = (why: "timeout" | "aborted" | "quiet"): void => {
    stopped ??= why;
    group.kill(() => sub.kill("SIGKILL"));
  };
  // Q1: a long Bash command is never a silence; only a quiet call with no Bash tool open is stopped.
  const quietMs = io.quietMs !== undefined && Number.isFinite(io.quietMs) && io.quietMs > 0 ? io.quietMs : undefined;
  const quietTimer =
    quietMs === undefined
      ? undefined
      : setInterval(() => {
          const quiet = Date.now() - lastOutAt;
          if (stopped !== null || openBash.size > 0 || quiet < quietMs) return;
          quietSec = Math.round(quiet / 1000);
          stop("quiet");
        }, Math.min(1000, Math.max(20, Math.floor(quietMs / 5))));
  // Defect 49: once claude has ended, kill what is left of its group, once (also so a leftover holding the pipes
  // does not keep `await sub` waiting).
  sub.nodeChildProcess.on("exit", group.end);
  const timer = setTimeout(() => stop("timeout"), io.timeoutMs);
  const onAbort = (): void => stop("aborted");
  if (io.signal?.aborted) onAbort();
  else io.signal?.addEventListener("abort", onAbort, { once: true });
  let proc: Awaited<typeof sub>;
  try {
    proc = await sub;
  } finally {
    group.end();
    clearTimeout(timer);
    if (quietTimer !== undefined) clearInterval(quietTimer);
    io.signal?.removeEventListener("abort", onAbort);
  }
  const stdout = typeof proc.stdout === "string" ? proc.stdout : "";
  const result = parseResult(stdout);
  const exitCode = typeof proc.exitCode === "number" ? proc.exitCode : null;

  const outcome = ((): CallOutcome => {
    if (stopped !== null) {
      const turns = result && typeof result["num_turns"] === "number" ? result["num_turns"] : 0;
      if (stopped === "quiet") {
        return { kind: "quiet", message: `killed after ${quietSec} s of silence`, costUsd: null, turns, seconds: quietSec };
      }
      const message = stopped === "timeout" ? `killed after ${io.timeoutMs} ms` : "killed: the run was interrupted";
      return { kind: stopped, message, costUsd: null, turns };
    }
    if (!result) {
      const stderr = typeof proc.stderr === "string" ? proc.stderr.trim() : "";
      const why = proc.failed && exitCode === null ? proc.shortMessage : `exit ${exitCode ?? "none"}`;
      return { kind: "infra", message: `claude returned no result JSON (${why})${stderr ? `: ${stderr}` : ""}`, costUsd: null };
    }
    return classify(result, io.validate);
  })();

  // Q1: `outcome` is what agent-stack decided when the call ended; the stats read it first.
  // `argv` is the whole started command: inside the wall the tool, `--settings`, the wall file, `--`, then `claude`.
  mkdirSync(io.callsDir, { recursive: true });
  writeFileSync(
    join(io.callsDir, `${io.callNo}-${spec.role}.json`),
    JSON.stringify(
      { argv: [launch.file, ...launch.argv], exitCode, result: result ?? stdout, outcome: statsKind(outcome.kind), ...(loops.length > 0 ? { loops } : {}) },
      null,
      2
    ) + "\n"
  );
  return outcome;
}
