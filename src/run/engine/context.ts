/**
 * What every step handler gets, and the interface a mode implements. Quick mode is `steps-quick.ts`;
 * task mode (T9) plugs in as a second `ModeSteps` with its own handlers for clarify … gate:plan-approve.
 */
import { runCheck, type CheckRun } from "../checks.js";
import type { Prompter } from "../gate.js";
import type { Progress } from "./progress.js";
import type { Next, RunConfig, RunFile, RunTask } from "../types.js";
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
  label: "test" | "lint" | "verify";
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

/**
 * A check the driver runs. Only the harness scripts (`.claude/bin/…`: verify, trace) get `AGENT_STACK_RUN`, so
 * they find the stage of a run in spec flow branch, whose branch name has none (AC-89); the project's own
 * commands (test, lint) do not, so nothing they start passes as a driver call. Every check gets the run mark
 * `AGENT_STACK_OWNER` (stop1 AC-1). watch1 AC-6: the watch starts at the spawn; however the check ends, runCheck's
 * group kill has run, then the watch stops and cleanup runs before the result, unchanged, is returned. No spawn (an
 * empty command, an aborted signal): no watch, no reading (AC-16).
 */
export async function driverCheck(ctx: Ctx, cmd: string): Promise<CheckRun> {
  const env: Record<string, string> = {
    ...(/^\s*\.claude\/bin\//.test(cmd) ? { AGENT_STACK_RUN: ctx.run.id } : {}),
    AGENT_STACK_OWNER: ownerValue(process.env["AGENT_STACK_OWNER"], ctx.run.id, process.pid),
  };
  let watched: ChildWatch | null = null;
  try {
    return await runCheck(cmd, ctx.projectDir, ctx.cfg.checkTimeoutMin * 60_000, ctx.signal, env, (pid) => {
      watched = watchChild(ctx, pid);
    });
  } finally {
    await cleanUpChild(ctx, watched, "check");
  }
}
