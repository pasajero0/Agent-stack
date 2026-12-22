/** A check the driver runs: the allow list before it, the watch around it, the lines about it (allow1, watch1, Q1). */
import { readFileSync } from "node:fs";
import { checkAllowed, checkFailed, cleanCommand } from "../../core/config/allow-list.js";
import { runCheck, type CheckRun } from "./checks.js";
import { isRecord } from "../../../utils/is-record.js";
import { RunError } from "../../../shared/errors.js";
import { ownerValue } from "../../adapters/process/leftovers.js";
import { cleanUpChild, watchChild, type ChildWatch } from "../../adapters/process/child-watch.js";
import { Interrupted, resumeHint, type Ctx } from "../../adapters/run/context.js";
import { planPath } from "../../adapters/run/plan-file.js";
import { senseWhile } from "../../adapters/load/load-guard.js";
import { valveCommand } from "../../adapters/load/load-valve.js";
import { cutTarget } from "../../../adapters/claude/stream-lines.js";
import { dropVerifyLock, timedOutError } from "./task-core.js";

/** Q1 AC-78: what the check's two lines say about it: its place among the step's commands, the final check, a rerun. */
export interface CheckNote {
  /** 1-based number and count; shown only when the count is above 1. */
  number?: number;
  count?: number;
  /** The final check before gate:accept. */
  final?: boolean;
  /** A rerun of a red check. */
  rerun?: boolean;
  /** A measurement of gate:measure (measure2): the full tests, health or trace. */
  measure?: boolean;
  /** Defect 149: this command is part `i` of `n` of a split file command. */
  part?: { i: number; n: number };
}

export function checkName(n: CheckNote): string {
  const part = n.part !== undefined && n.part.n > 1 ? ` part ${n.part.i} of ${n.part.n}` : "";
  if (n.measure === true) return `measurement${part}`;
  const base = n.final === true ? "final check" : "check";
  const place = n.count !== undefined && n.count > 1 && n.number !== undefined ? ` ${n.number}/${n.count}` : "";
  return `${base}${place}${part}${n.rerun === true ? " rerun" : ""}`;
}

export function checkResult(r: CheckRun): string {
  if (r.aborted) return "aborted";
  if (r.timedOut) return "timed out";
  return r.exit === 0 ? "ok" : `red (exit ${r.exit})`;
}

/**
 * One spawn of a check, with its watch and cleanup. The valve changes only what runs; the result names the command
 * as it was given.
 */
async function runWatched(ctx: Ctx, cmd: string, env: Record<string, string>): Promise<CheckRun> {
  const { checkTimeoutMin, checkSilentMin } = ctx.cfg;
  let watched: ChildWatch | null = null;
  try {
    const r = await runCheck(
      valveCommand(cmd, ctx.projectDir),
      ctx.projectDir,
      checkTimeoutMin * 60_000,
      ctx.signal,
      env,
      (pid) => {
        watched = watchChild(ctx, pid);
      },
      checkSilentMin * 60_000
    );
    return { ...r, cmd };
  } finally {
    await cleanUpChild(ctx, watched, "check");
  }
}

/**
 * A check the driver runs. Only the harness scripts (`.claude/bin/…`: verify, trace) get `AGENT_STACK_RUN`, so
 * they find the stage of a run in spec flow branch, whose branch name has none (AC-89); the project's own
 * commands (test, lint) do not, so nothing they start passes as a driver call. Every check gets the run mark
 * `AGENT_STACK_OWNER` (stop1 AC-1). watch1 AC-6: the watch starts at the spawn; however the check ends, runCheck's
 * group kill has run, then the watch stops and cleanup runs before the result, unchanged, is returned. No spawn (an
 * empty command, an aborted signal): no watch, no reading (AC-16).
 */
export async function driverCheck(ctx: Ctx, cmd: string, what: string, note: CheckNote = {}): Promise<CheckRun> {
  // allow1 AC-10: checked before it runs; a refusal throws, so nothing runs and nothing is rerun.
  const verifies = checkBeforeRun(ctx, cmd, what);
  const env: Record<string, string> = {
    ...(/^\s*\.claude\/bin\//.test(cmd) ? { AGENT_STACK_RUN: ctx.run.id } : {}),
    AGENT_STACK_OWNER: ownerValue(process.env["AGENT_STACK_OWNER"], ctx.run.id, process.pid),
  };
  let r: CheckRun;
  // Q1 AC-78: an empty command is skipped without a line; any other check says it starts, is heard while it runs, and says how it ended.
  const said = cmd.trim() !== "";
  const name = checkName(note);
  const say = (line: string): void => {
    ctx.out(line);
    ctx.progress.line(line);
  };
  const started = Date.now();
  let stopBeat: (() => void) | null = null;
  if (said) {
    say(`${name} · ${cutTarget(cmd)}`);
    stopBeat = ctx.progress.heartbeat(ctx.out);
  }
  // Q1 load guard: the sensor once a minute while the check runs; the valve gives a vitest check two workers.
  const stopLoad = said ? senseWhile(ctx) : null;
  try {
    r = await runWatched(ctx, cmd, env);
    // Q1: a hung check (silent for run.checkSilentMin) is run once more; a second silent run stays timed out.
    if (r.silent === true) {
      say(`   ${name}: hung, silent ${ctx.cfg.checkSilentMin} min, run again`);
      dropVerifyLock(ctx, r);
      r = await runWatched(ctx, cmd, env);
    }
  } finally {
    stopBeat?.();
    stopLoad?.();
  }
  if (said && !r.skipped) say(`   ${name}: ${checkResult(r)} in ${Math.round((Date.now() - started) / 1000)}s`);
  // allow1: verify exits 3 when it refused a requested verify; that is a refusal, not a red check.
  if (verifies !== null && r.exit === 3 && !r.aborted && !r.timedOut && !r.skipped) throw verifyRefusal(r.tail, verifies, what, cmd);
  return r;
}

/** What runCheckStep does with a timed-out check: throw the timeout error for `throw` (with `extra` text), or return it. */
type OnTimeout = { throw: string; extra?: string } | "keep";

/**
 * The one entry for a check a step runs (ADR 0019 §2): driverCheck, then Interrupted on abort, then `onTimeout`.
 * `keep` returns the timed-out result for the caller to judge.
 */
export async function runCheckStep(
  ctx: Ctx,
  cmd: string,
  what: string,
  opts: { note?: CheckNote; onTimeout: OnTimeout }
): Promise<CheckRun> {
  const r = await driverCheck(ctx, cmd, what, opts.note ?? {});
  if (r.aborted) throw new Interrupted();
  if (r.timedOut && opts.onTimeout !== "keep") throw timedOutError(ctx, opts.onTimeout.throw, r, opts.onTimeout.extra);
  return r;
}

/**
 * Defect 149: the parts of a split file command, one after another through runCheckStep. The result is green only when
 * every part is green. A red part does not stop the later parts, so the feedback names all red files; a timed-out part
 * does. One command is run as it is, with no part note.
 */
export async function runCheckParts(
  ctx: Ctx,
  cmds: readonly string[],
  what: string,
  opts: { note?: CheckNote; onTimeout: OnTimeout }
): Promise<CheckRun> {
  const first = cmds[0] ?? "";
  if (cmds.length <= 1) return runCheckStep(ctx, first, what, opts);
  const runs: CheckRun[] = [];
  for (let i = 0; i < cmds.length; i++) {
    const r = await runCheckStep(ctx, cmds[i] ?? "", what, { ...opts, note: { ...opts.note, part: { i: i + 1, n: cmds.length } } });
    runs.push(r);
    if (r.timedOut) break;
  }
  const bad = runs.filter((r) => r.timedOut === true || (!r.skipped && r.exit !== 0));
  const timedOut = bad.find((r) => r.timedOut === true);
  const failing = bad.map((r) => r.failing ?? "").filter((t) => t !== "").join("\n");
  const combined: CheckRun = {
    cmd: cmds.join(" ; "),
    exit: bad[0]?.exit ?? 0,
    skipped: runs.every((r) => r.skipped),
    tail: bad.length > 0 ? bad.map((r) => r.tail).join("\n") : (runs[runs.length - 1]?.tail ?? ""),
  };
  if (failing !== "") combined.failing = failing;
  if (timedOut !== undefined) {
    combined.timedOut = true;
    if (timedOut.silent === true) combined.silent = true;
  }
  return combined;
}

/**
 * allow1: a check command the allow list refused (AC-10). The loop turns it into gate:limit `refused-command` with
 * `returnTo` = the step. `cmd` is cleaned as the refusal line's text; `why` is `<reason>: <text>`.
 */
export class CommandRefused extends Error {
  constructor(
    readonly what: string,
    readonly cmd: string,
    readonly why: string
  ) {
    super(`refused by the allow list: ${what}: ${cmd} (${why})`);
    this.name = "CommandRefused";
  }
}

/**
 * allow1 AC-10: `allowed <cmd>`. Refused: CommandRefused. A check that fails (exit 2, no start, over 10 s, another
 * code) is exit 1 with `next` kept and the resume hint (AC-5).
 */
export function requireAllowed(ctx: Ctx, cmd: string, what: string): void {
  const r = checkAllowed(ctx.projectDir, cmd);
  if (r.kind === "allowed") return;
  if (r.kind === "failed") throw new RunError(checkFailed(r.why, resumeHint(ctx.run.id)), 1);
  throw new CommandRefused(what, cleanCommand(cmd), r.why);
}

/** `.claude/bin/verify [--dry] [ids]`, as the driver writes it; group 1 holds the arguments. */
const VERIFY = /^\s*(?:\.\/)?\.claude\/bin\/verify(?:\s+(.*))?$/;

/** The verify of each task in the stage's plan file on disk, in its order; empty when it cannot be read. */
function planVerifies(projectDir: string, stage: string | null): Map<string, string> {
  const out = new Map<string, string>();
  if (stage === null) return out;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(planPath(projectDir, stage), "utf8"));
  } catch {
    // verify itself reports a missing or broken plan file (exit 2), as a red check.
    return out;
  }
  if (!isRecord(raw) || !Array.isArray(raw.tasks)) return out;
  for (const t of raw.tasks) if (isRecord(t) && typeof t.id === "string" && typeof t.verify === "string") out.set(t.id, t.verify);
  return out;
}

/**
 * allow1 AC-10: the command, then for `.claude/bin/verify [--dry] [ids]` the verify of each task it will run (no
 * ids: every task), read from the plan file on disk. Returns that map for a verify command, else null.
 */
function checkBeforeRun(ctx: Ctx, cmd: string, what: string): Map<string, string> | null {
  if (cmd.trim() === "") return null;
  requireAllowed(ctx, cmd, what);
  const m = VERIFY.exec(cmd);
  if (m === null) return null;
  const verifies = planVerifies(ctx.projectDir, ctx.run.stage);
  const args = (m[1] ?? "").split(/\s+/).filter((a) => a !== "");
  const ids = args[0] === "--dry" ? args.slice(1) : args;
  for (const id of ids.length > 0 ? ids : [...verifies.keys()]) {
    const v = verifies.get(id);
    if (v !== undefined && v.trim() !== "") requireAllowed(ctx, v, `${id} verify`);
  }
  return verifies;
}

const VERIFY_REFUSED = /^FAIL (\S+) — verify command refused by the allow list \((.*)$/;

/** The refusal verify printed (`FAIL <id> — verify command refused by the allow list (<why>): <cmd>`), or a plain one. */
function verifyRefusal(tail: string, verifies: Map<string, string>, what: string, cmd: string): CommandRefused {
  for (const line of tail.split("\n")) {
    const m = VERIFY_REFUSED.exec(line.trim());
    if (m?.[1] === undefined || m[2] === undefined) continue;
    const rest = m[2];
    const known = verifies.get(m[1]);
    if (known !== undefined && rest.endsWith(`): ${known.trim()}`)) {
      return new CommandRefused(`${m[1]} verify`, cleanCommand(known), rest.slice(0, rest.length - known.trim().length - 3));
    }
    const i = rest.lastIndexOf("): ");
    if (i >= 0) return new CommandRefused(`${m[1]} verify`, cleanCommand(rest.slice(i + 3)), rest.slice(0, i));
  }
  return new CommandRefused(what, cleanCommand(cmd), "verify exited 3: a verify command is refused by the allow list");
}
