/**
 * What every step handler gets, and the interface a mode implements. Quick mode is `steps-quick.ts`;
 * task mode (T9) plugs in as a second `ModeSteps` with its own handlers for clarify … gate:plan-approve.
 * The watch of a child is in `child-watch.ts`, the checks the driver runs are in `driver-check.ts`.
 */
import type { Prompter } from "../gate.js";
import type { Progress } from "./progress.js";
import type { AnswerSource, Complexity, Next, RunConfig, RunFile, RunTask, Tier } from "../types.js";
import type { StepEvent, StepKind } from "./transitions.js";
import { commandName } from "./command.js";
import type { ProcessIo } from "../leftovers.js";
import type { LoadIo } from "../load-source.js";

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
  /** The load source of the load guard (Q1); absent means the real one (`os.loadavg`). Tests pass a fake. */
  load?: LoadIo;
  /** Q1: the end-of-run step (the metrics tables); absent means none. */
  atEnd?: (projectDir: string, runId: string, out: (line: string) => void) => Promise<void>;
}

/** `task` is the id from `next` (`implement:<task>` …), null for steps without one. */
export type StepHandler = (ctx: Ctx, task: string | null) => Promise<StepEvent>;

export type { Complexity, Tier };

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
