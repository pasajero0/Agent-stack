/**
 * One call as the engine runs it: the fuse check, the run file and the head and end lines, the network wait and
 * restart (Q1), and the restart of a quiet call (Q1). Used by `call.ts`.
 */
import { join } from "node:path";
import { callClaude } from "../../../adapters/claude/claude.js";
import { ownerValue } from "../../adapters/process/leftovers.js";
import type { Model } from "../../../adapters/claude/types.js";
import type { CallOutcome } from "../../../adapters/claude/types-call.js";
import { parseTaskStep } from "../../core/rules/task-step.js";
import { validateOutput } from "../../core/rules/schemas.js";
import { runDir, writeRun } from "../../core/run-file/store.js";
import type { Role } from "../../core/types/types.js";
import { callLimits, callSpec, fuseReached, type CallTarget } from "./call-limits.js";
import { cleanUpChild, watchChild, type ChildWatch } from "../../adapters/process/child-watch.js";
import { Interrupted, type Ctx } from "../../adapters/run/context.js";

/** What a call settles to: a `quiet` outcome never leaves `callOnce`. */
type SettledOutcome = Exclude<CallOutcome, { kind: "quiet" }>;

/**
 * One call of `target.role`, or null when the fuse is reached before it (AC-35): the call count and the run file
 * before the call (so the count survives a kill), the head and end lines, and the cost after it (AC-62).
 */
export async function callOnce(ctx: Ctx, target: CallTarget, model: Model, prompt: string, effort: string | undefined): Promise<SettledOutcome | null> {
  let o = await callQuietSafe(ctx, target, model, prompt, effort);
  // Q1: a network or proxy failure waits and starts the same call again, at most NETWORK_RETRIES more times; no
  // attempt is counted, and the fuse counts each call as usual.
  for (let retry = 1; retry <= NETWORK_RETRIES; retry++) {
    if (o === null || o.kind !== "infra" || o.network !== true) return o;
    const waitMs = networkWaitMs(ctx);
    const line = `   network: the ${target.role} call failed (${o.message}); waiting ${Math.round(waitMs / 1000)}s, then call ${retry + 1} of ${NETWORK_RETRIES + 1}`;
    ctx.out(line);
    ctx.progress.line(line);
    await pause(waitMs, ctx.signal);
    o = await callQuietSafe(ctx, target, model, prompt, effort);
  }
  if (o !== null && o.kind === "infra" && o.network === true) {
    return { ...o, message: `the network or proxy failed on ${NETWORK_RETRIES + 1} calls in a row: ${o.message}` };
  }
  return o;
}

/** Q1: at most this many more calls after a network or proxy failure. */
const NETWORK_RETRIES = 2;
const NETWORK_WAIT_MS = 30_000;

/** The wait before the same call starts again; tests shorten it with `AGENT_STACK_NETWORK_WAIT_MS`. */
function networkWaitMs(ctx: Ctx): number {
  const n = Number(ctx.env["AGENT_STACK_NETWORK_WAIT_MS"] ?? process.env["AGENT_STACK_NETWORK_WAIT_MS"]);
  return Number.isFinite(n) && n >= 0 && (ctx.env["AGENT_STACK_NETWORK_WAIT_MS"] ?? process.env["AGENT_STACK_NETWORK_WAIT_MS"]) !== undefined
    ? n
    : NETWORK_WAIT_MS;
}

/** A wait that an abort ends at once as `Interrupted` (v04 AC-51). */
function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Interrupted());
    const onAbort = (): void => {
      clearTimeout(t);
      reject(new Interrupted());
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function callQuietSafe(ctx: Ctx, target: CallTarget, model: Model, prompt: string, effort: string | undefined): Promise<SettledOutcome | null> {
  const first = await callAttempt(ctx, target, model, prompt, effort);
  if (first === null || first.kind !== "quiet") return first;
  // Q1: a silent call is stopped and started again once, with the same prompt; no attempt is counted, and the
  // fuse counts the new call as usual (callAttempt checks it).
  noteQuietStop(ctx, target.role, first.seconds, "starting it again");
  const second = await callAttempt(ctx, target, model, prompt, effort);
  if (second === null || second.kind !== "quiet") return second;
  noteQuietStop(ctx, target.role, second.seconds, "ending it as a timeout");
  return { kind: "timeout", message: second.message, costUsd: second.costUsd, turns: second.turns };
}

/** Q1: one line that names the role and the silence, printed and logged; the stop goes into the run file. */
function noteQuietStop(ctx: Ctx, role: Role, seconds: number, then: string): void {
  const line = `   quiet: the ${role} call printed nothing for ${seconds}s; ${then}`;
  ctx.out(line);
  ctx.progress.line(line);
  const task = parseTaskStep(ctx.run.next)?.task;
  (ctx.run.quietStops ??= []).push({ role, ...(task !== undefined ? { task } : {}), at: new Date().toISOString(), seconds });
  writeRun(ctx.projectDir, ctx.run);
}

async function callAttempt(ctx: Ctx, target: CallTarget, model: Model, prompt: string, effort: string | undefined): Promise<CallOutcome | null> {
  const { run } = ctx;
  const role = target.role;
  if (fuseReached(run)) return null;
  run.calls += 1;
  writeRun(ctx.projectDir, run);
  const limit = run.fuse !== "off" && "calls" in run.fuse ? `/${run.fuse.calls}` : "";
  const head = `-> ${run.next} · ${role} · ${model}${effort !== undefined ? ` · ${effort}` : ""} · call ${run.calls}${limit} ...`;
  ctx.out(head);
  ctx.progress.line(head);
  const started = Date.now();
  // watch1 AC-5, AC-22: the watch starts at the spawn; whatever way the call ends (a throw too), callClaude's group
  // kill has run, then the watch stops and cleanup runs before the outcome or the error goes on.
  let watched: ChildWatch | null = null;
  let o: CallOutcome;
  // Q1 AC-78: a line `still running` while the call is quiet; stopped however the call ends.
  const stopBeat = ctx.progress.heartbeat(ctx.out);
  try {
    o = await callClaude(callSpec(ctx, target, model, effort), {
      cwd: ctx.projectDir,
      prompt,
      runId: run.id,
      owner: ownerValue(process.env["AGENT_STACK_OWNER"], run.id, process.pid),
      callsDir: join(runDir(ctx.projectDir, run.id), "calls"),
      callNo: run.calls,
      timeoutMs: callLimits(ctx.cfg, role).timeoutMs,
      quietMs: ctx.cfg.quietTimeoutMin * 60_000,
      env: ctx.env,
      validate: (v) => validateOutput(role, v),
      signal: ctx.signal,
      onTool: (line) => {
        ctx.out(line);
        ctx.progress.line(line);
      },
      onLoop: (line) => {
        ctx.out(line);
        ctx.progress.line(line);
      },
      onSpawn: (pid) => {
        watched = watchChild(ctx, pid);
      },
    });
  } finally {
    stopBeat();
    await cleanUpChild(ctx, watched, "call");
  }
  // AC-62: an unknown cost is counted apart, never as $0.
  if (o.costUsd === null) run.costUnknownCalls += 1;
  else run.costUsd += o.costUsd;
  const end = `   ${o.kind} in ${Math.round((Date.now() - started) / 1000)}s`;
  ctx.out(end);
  ctx.progress.line(end);
  return o;
}
