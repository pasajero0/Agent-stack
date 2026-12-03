/**
 * What every step handler gets, and the interface a mode implements. Quick mode is `steps-quick.ts`;
 * task mode (T9) plugs in as a second `ModeSteps` with its own handlers for clarify … gate:plan-approve.
 */
import { readFileSync } from "node:fs";
import { checkAllowed, checkFailed, cleanCommand } from "../allow-list.js";
import { runCheck, type CheckRun } from "../checks.js";
import { isObj } from "../config.js";
import { RunError } from "../errors.js";
import type { Prompter } from "../gate.js";
import { tasksPath } from "./plan-file.js";
import { cutTarget, type Progress } from "./progress.js";
import type { AnswerSource, Next, RunConfig, RunFile, RunTask } from "../types.js";
import type { StepEvent, StepKind } from "./transitions.js";
import { commandName } from "./command.js";
import {
  cleanup,
  cleanupLine,
  cleanupOffLine,
  cleanupOn,
  cleanupRecord,
  ownerValue,
  turnCleanupOff,
  type CleanupWhen,
  type ProcessIo,
} from "../leftovers.js";
import { ownSet, startWatch, type ProcessWatch } from "../process-watch.js";
import { registerWatch } from "./signals.js";

export interface Ctx {
  projectDir: string;
  cfg: RunConfig;
  /** The run file in memory; the loop writes it after every step. Handlers mutate it. */
  run: RunFile;
  mode: ModeSteps;
  prompter: Prompter;
  /**
   * The gate the run waits at reads `--answer` lines (AC-70): an invalid answer is a refusal, and the answers
   * reach only that gate. Cleared once it decides.
   */
  answering: boolean;
  /**
   * metrics2 D1, D8: the answer source of this driver: the `--by`/`--ground` flags under `--answer`, human/human at a
   * terminal, none otherwise (absent = none). A gate record gets it only when an answer was read since the last record.
   */
  answerSource?: AnswerSource;
  /** An answer was read since the last gate record; `ask` sets it, a gate record clears it. */
  answered?: boolean;
  out: (line: string) => void;
  /** Extra environment for Claude calls (AGENT_STACK_CLAUDE and the fake's variables in tests). */
  env: Record<string, string>;
  /** Aborted on SIGINT/SIGTERM: kills the current call, the loop then exits 1 (AC-51). */
  signal: AbortSignal;
  /** What the run is doing, for `now.json`, `progress.log` and the status line (AC-79). */
  progress: Progress;
  /** The process list and kills of this driver (stop1, watch1). */
  processes: ProcessIo;
}

/** `task` is the id from `next` (`implement:<task>` …), null for steps without one. */
export type StepHandler = (ctx: Ctx, task: string | null) => Promise<StepEvent>;

export type Tier = "S" | "M" | "L";

export type Complexity = "low" | "medium" | "high";

/** What implement, checks and review need to know about a task; the mode supplies it. */
export interface TaskInfo {
  id: string;
  desc: string;
  /** Criterion texts (AC-16 prompt); empty in quick mode. */
  criteria: string[];
  tier: Tier;
  complexity: Complexity;
  risky: boolean;
  /** A fix task F<k> from gate:accept. */
  fix: boolean;
  /** The task's verify command; empty in quick mode. */
  verify: string;
}

export interface CheckItem {
  label: "test" | "test-files" | "lint" | "verify";
  cmd: string;
}

/** Input to a mode's start: everything is read before the run folder exists. */
export interface StartInput {
  projectDir: string;
  cfg: RunConfig;
  description: string;
  stage: string | null;
  /** The current branch (HEAD is not detached here) and its sha. */
  branch: string;
  head: string;
}

export interface StartPlan {
  next: Next;
  tasks: RunTask[];
  /** A work branch the driver creates from HEAD right after the lock (quick/<slug>); null for none. */
  newBranch: string | null;
  /** `--stage`: the stage id gate:answers proposes (task mode); the confirmed id is `run.stage`. */
  stagePrefill: string | null;
}

export interface ModeSteps {
  /** Attempts per task, fix tasks included: quick 2, task 3 (AC-25, AC-33). */
  maxAttempts: number;
  /** Mode-only step handlers; the common ones are registered in steps-common.ts. */
  handlers: Partial<Record<StepKind, StepHandler>>;
  /** Mode refusals (a `RunError`) and the run's initial fields. */
  start(input: StartInput): StartPlan;
  taskInfo(ctx: Ctx, id: string): TaskInfo;
  /** Commands of the checks step (AC-19, AC-22, AC-25). */
  checkItems(ctx: Ctx, task: RunTask, info: TaskInfo): CheckItem[];
  /**
   * Whether the green checks are followed by a review (AC-20, AC-25). `diffLines` is the task diff size; an
   * empty diff (0) is reviewed too unless the mode says otherwise (AC-46).
   */
  needsReview(ctx: Ctx, task: RunTask, diffLines: number): boolean;
  /** The task base-check hands over to. */
  firstTask(ctx: Ctx): string;
  /** The task after `id`, or null when gate:accept follows. */
  nextTaskAfter(ctx: Ctx, id: string): string | null;
  /** The final check gate:accept runs first, or null for none (AC-21, AC-61). */
  finalCheck?(ctx: Ctx): CheckItem | null;
  /** The command the start check runs before a task's first attempt, or null for none (AC-63). */
  startCheck?(ctx: Ctx, task: RunTask, info: TaskInfo): string | null;
}

/** Thrown when the signal aborts a call or a gate; the loop writes the run and exits 1 (AC-51). */
export class Interrupted extends Error {
  constructor() {
    super("interrupted");
    this.name = "Interrupted";
  }
}

export function newTask(id: string): RunTask {
  return { id, taskBase: null, attempts: 0, blockingCount: null, lastFeedback: null, checks: [], notes: [], allowedChanges: [], pendingChanges: [], commit: null };
}

export function findTask(ctx: Ctx, id: string): RunTask {
  const t = ctx.run.tasks.find((x) => x.id === id);
  if (!t) throw new Error(`run ${ctx.run.id} has no task ${id}`);
  return t;
}

/** The hint to continue a run, with the command name (AC-73). */
export const resumeHint = (id: string): string => `${commandName()} run --resume ${id}`;

/** The hint to cancel a run, with the command name (AC-73, AC-74). */
export const cancelHint = (id: string): string => `${commandName()} run --cancel ${id}`;

/** The watch the engine started for one spawned child of a call or a check (watch1). */
export interface ChildWatch {
  child: number;
  watch: ProcessWatch;
  /** Takes the watch out of the live watch registry; false when the driver's end path took it already (AC-8). */
  remove: () => boolean;
}

/** watch1 AC-15: a reading error turns cleanup off for this io: the line once, `run.cleanupOff`. The loop writes the run. */
function cleanupOffAfterError(ctx: Ctx, reason: string): void {
  if (turnCleanupOff(ctx.processes, reason)) ctx.out(cleanupOffLine(reason));
  ctx.run.cleanupOff = reason;
}

/**
 * watch1 AC-1: the watch of the spawned child `child`, or null when cleanup is off for `ctx.processes`. The own set
 * takes the child and what carries the own token `<run id>:<driver pid>`. AC-8: the watch goes into the live watch
 * registry, so the driver's end path finds it.
 */
export function watchChild(ctx: Ctx, child: number): ChildWatch | null {
  if (!cleanupOn(ctx.processes)) return null;
  const set = ownSet(child, `${ctx.run.id}:${process.pid}`);
  const watch = startWatch(ctx.processes, set, (reason) => cleanupOffAfterError(ctx, reason));
  const remove = registerWatch({ run: ctx.run, projectDir: ctx.projectDir, io: ctx.processes, watch, child });
  return { child, watch, remove };
}

/**
 * watch1 AC-5, AC-6: after the group kill, stops the watch (a reading in flight is added), then cleans up the own
 * set. A cleanup that counts adds its record to `run.cleanups` and prints its line through the output and
 * `progress.log`. A reading error (of the watch or of cleanup) turns cleanup off; what was counted stays recorded.
 * AC-8: the watch leaves the registry only after the stop, so a second signal during that wait still finds it; when
 * the end path took it already, it is cleaned up, and nothing more runs here.
 */
export async function cleanUpChild(ctx: Ctx, w: ChildWatch | null, when: CleanupWhen): Promise<void> {
  if (w === null) return;
  await w.watch.stop();
  if (!w.remove()) return;
  // AC-15: after a watch reading error no further reading goes through this io.
  if (!cleanupOn(ctx.processes)) return;
  const result = cleanup(ctx.processes, w.watch.set, when, w.child);
  const record = cleanupRecord(result, ctx.run.next);
  if (record !== null) {
    (ctx.run.cleanups ??= []).push(record);
    const line = cleanupLine(record);
    ctx.out(line);
    ctx.progress.line(line);
  }
  if (result.error !== null) cleanupOffAfterError(ctx, result.error);
}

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
}

export function checkName(n: CheckNote): string {
  if (n.measure === true) return "measurement";
  const base = n.final === true ? "final check" : "check";
  const place = n.count !== undefined && n.count > 1 && n.number !== undefined ? ` ${n.number}/${n.count}` : "";
  return `${base}${place}${n.rerun === true ? " rerun" : ""}`;
}

export function checkResult(r: CheckRun): string {
  if (r.aborted) return "aborted";
  if (r.timedOut) return "timed out";
  return r.exit === 0 ? "ok" : `red (exit ${r.exit})`;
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
  let watched: ChildWatch | null = null;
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
  try {
    r = await runCheck(cmd, ctx.projectDir, ctx.cfg.checkTimeoutMin * 60_000, ctx.signal, env, (pid) => {
      watched = watchChild(ctx, pid);
    });
  } finally {
    stopBeat?.();
    await cleanUpChild(ctx, watched, "check");
  }
  if (said && !r.skipped) say(`   ${name}: ${checkResult(r)} in ${Math.round((Date.now() - started) / 1000)}s`);
  // allow1: verify exits 3 when it refused a requested verify; that is a refusal, not a red check.
  if (verifies !== null && r.exit === 3 && !r.aborted && !r.timedOut && !r.skipped) throw verifyRefusal(r.tail, verifies, what, cmd);
  return r;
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

/** The verify of each task in the stage's tasks.json on disk, in its order; empty when it cannot be read. */
function planVerifies(projectDir: string, stage: string | null): Map<string, string> {
  const out = new Map<string, string>();
  if (stage === null) return out;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(tasksPath(projectDir, stage), "utf8"));
  } catch {
    // verify itself reports a missing or broken tasks.json (exit 2), as a red check.
    return out;
  }
  if (!isObj(raw) || !Array.isArray(raw.tasks)) return out;
  for (const t of raw.tasks) if (isObj(t) && typeof t.id === "string" && typeof t.verify === "string") out.set(t.id, t.verify);
  return out;
}

/**
 * allow1 AC-10: the command, then for `.claude/bin/verify [--dry] [ids]` the verify of each task it will run (no
 * ids: every task), read from tasks.json on disk. Returns that map for a verify command, else null.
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
