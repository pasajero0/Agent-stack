/**
 * What start, resume and cancel share: the options, the error guard, the mode lookup, the tree and lock checks,
 * and `drive` (build the context, run the loop). Spec: docs/specs/v04/SPEC.md, "CLI", AC-49, AC-50, AC-70.
 */
import { outOf } from "../../../utils/out-of.js";
import { RunError } from "../../core/rules/errors.js";
import { answersPrompter, nonePrompter, selectPrompter, type Prompter } from "../../adapters/run/gate.js";
import { endRun } from "./end-run.js";
import { ask, recordGate } from "../../blocks/gate/common.js";
import { dirtyPaths } from "../../adapters/git/git.js";
import { lockedRunState, readLock, writeRun } from "../../core/run-file/store.js";
import { cleanupOffLine, markCheckOnce } from "../../adapters/process/leftovers.js";
import { realProcesses, type ProcessIo } from "../../../adapters/process/proc-list.js";
import type { AnswerSource, Mode, RunFile } from "../../core/types/types.js";
import type { RunConfig } from "../../core/types/types-modules.js";
import { resumeHint, type Ctx, type ModeSteps } from "../../adapters/run/context.js";
import { cleanupOffGate, GO_ON } from "../gates/cleanup-off.js";
import { A, readAnswer } from "../../blocks/gate/card.js";
import { runLoop, type ExitCode } from "./loop.js";
import { Progress } from "../../adapters/run/progress.js";
import { AWAKE_OVERLAP_MS } from "../../core/config/lists.js";
import { makeAwake, realAwakeIo, sweepAwake, type Awake, type AwakeIo } from "../../adapters/process/keep-awake.js";
import type { LoadIo } from "../../../adapters/load/load-source.js";
import { storyMode } from "../planner/steps-story.js";
import { taskMode } from "../task-cycle/steps-task.js";
import { commandName } from "../../core/config/command.js";

// ADR 0016: plan runs the story's planner steps; gate:plan-approve ends it, so it never reaches a task.
const MODES: Record<Mode, ModeSteps | null> = { task: taskMode, story: storyMode, plan: storyMode };

export interface EngineOptions {
  projectDir: string;
  /** Where the run's messages go; console.log by default. */
  out?: (line: string) => void;
  /** Extra environment for Claude calls and gate input (AGENT_STACK_GATE_INPUT). */
  env?: Record<string, string>;
  /** Whether stdin is a terminal; process.stdin.isTTY by default. */
  isTTY?: boolean;
  /** Aborted on SIGINT/SIGTERM (see `abortOnSignals`). */
  signal?: AbortSignal;
  /** The pid written to the lock; process.pid by default. */
  pid?: number;
  now?: Date;
  prompter?: Prompter;
  /** `--answer` lines for the gate the run waits at (AC-70); only `--resume` takes them. */
  answers?: string[];
  /** `--by` and `--ground` (metrics2 D1): the answer source of the gate records the `answers` make. */
  answerSource?: AnswerSource;
  /** The process list and kills (stop1, watch1); `realProcesses` by default. Tests pass a fake. */
  processes?: ProcessIo;
  /** The load source of the load guard (Q1); `os.loadavg` by default. Tests pass a fake. */
  load?: LoadIo;
  /** Replaces the whole keep-awake (Q1): starts it when the driver starts, returns its stop. Tests pass a fake. */
  awake?: (note: (line: string) => void) => () => void;
  /** The spawner, the killer and the platform of the keep-awake process (Q1); the real ones by default. Tests pass fakes. */
  awakeIo?: AwakeIo;
  /** Q1: runs when the run has finished or been cancelled (the metrics tables); given by `commands/run.ts`. */
  atEnd?: (projectDir: string, runId: string, out: (line: string) => void) => Promise<void>;
}

/** Prints a `RunError` and returns its code; anything else is a bug and propagates. */
export async function guard(o: EngineOptions, fn: () => Promise<ExitCode>): Promise<ExitCode> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof RunError) {
      outOf(o)(e.message);
      return e.exitCode;
    }
    throw e;
  }
}

export function modeSteps(mode: Mode): ModeSteps {
  const steps = MODES[mode];
  if (!steps) throw new RunError(`${mode} mode: not built yet. Use ${commandName()} run task "<description>" for now.`, 1);
  return steps;
}

/**
 * watch1 AC-9, AC-14: at every start and resume, before the first step. A reason turns cleanup off for this io:
 * one line, `run.cleanupOff`; a pass removes `cleanupOff`. Q1: a reason stops the run at gate:cleanup-off.
 */
const CANCELLED = Symbol("cancelled");

async function markCheckAtStart(ctx: Ctx): Promise<string | null | typeof CANCELLED> {
  const reason = markCheckOnce(ctx.processes);
  if (reason === null) {
    // F1: cleanup works now, so gate:cleanup-off is gone; its card and its answers are not used.
    const stale = ctx.run.card?.gate === "cleanup-off";
    if (stale && ctx.answering) {
      const left = ctx.prompter.left?.() ?? [];
      // The gate's words count as its letters: `cancel` as `c`, `go-on` as `g`.
      const raw = left[0]?.trim();
      const read = raw === undefined ? undefined : readAnswer(raw, [GO_ON, A.cancel]);
      const first = read === undefined || "refused" in read ? raw : read.line;
      if (first === "c") {
        // Q1: `c` still cancels the run, though the gate is gone.
        await ask(ctx, "cleanup-off> ");
        recordGate(ctx, "gate:cleanup-off", "cancel");
        // Only this cancel clears the stale card here; the loop clears it before the transition.
        ctx.run.card = null;
        await endRun(ctx, ctx.run, "cancelled");
        return CANCELLED;
      }
      if (first !== "g") {
        // Q1: every other answer for a gate that is gone is refused; the run keeps waiting and nothing is applied.
        ctx.run.status = "waiting";
        writeRun(ctx.projectDir, ctx.run);
        throw new RunError(
          `Process cleanup works now, so gate:cleanup-off is gone and the answer was meant for it. Run ${ctx.run.id} is at ${ctx.run.next}. Nothing was applied. Resume without --answer: ${resumeHint(ctx.run.id)}`,
          1
        );
      }
      // `g` is not needed any more: the answers are not used and the run goes on.
      ctx.out(`Process cleanup works now, so gate:cleanup-off is gone. Answers not used: ${left.map((a) => JSON.stringify(a)).join(", ")}.`);
      ctx.prompter = nonePrompter;
      ctx.answering = false;
    }
    if (stale) ctx.run.card = null;
    if (ctx.run.cleanupOff === undefined && !stale) return null;
    delete ctx.run.cleanupOff;
  } else {
    ctx.out(cleanupOffLine(reason));
    ctx.run.cleanupOff = reason;
  }
  writeRun(ctx.projectDir, ctx.run);
  return reason;
}

/**
 * Builds the context, runs the loop and closes the prompter whatever happens. `before` runs before the mark check;
 * `afterMark` runs after it, only when cleanup is on, before the first step; the run is written after it.
 */
export async function drive(
  o: EngineOptions,
  cfg: RunConfig,
  run: RunFile,
  mode: ModeSteps,
  before?: (ctx: Ctx) => void,
  afterMark?: (ctx: Ctx) => void
): Promise<ExitCode> {
  const env = o.env ?? {};
  const answering = o.answers !== undefined && o.answers.length > 0;
  // AC-70: `--answer` wins over AGENT_STACK_GATE_INPUT and the terminal.
  const prompter = answering ? answersPrompter(o.answers ?? []) : (o.prompter ?? selectPrompter({ ...process.env, ...env }, o.isTTY ?? Boolean(process.stdin.isTTY)));
  // metrics2 D1, D8: `--answer` takes only the given flags; a terminal is human/human; AGENT_STACK_GATE_INPUT and no input give none.
  const answerSource: AnswerSource = answering ? { ...(o.answerSource ?? {}) } : prompter.terminal === true ? { by: "human", ground: "human" } : {};
  const ctx: Ctx = {
    projectDir: o.projectDir,
    cfg,
    run,
    mode,
    prompter,
    answering,
    answerSource,
    answered: false,
    out: outOf(o),
    env,
    signal: o.signal ?? new AbortController().signal,
    progress: new Progress(o.projectDir, run.id, run.next),
    processes: o.processes ?? realProcesses,
    ...(o.load === undefined ? {} : { load: o.load }),
    ...(o.atEnd === undefined ? {} : { atEnd: o.atEnd }),
  };
  // Q1 keep awake: a detached process during a step; at a gate one that ends after run.awakeAtGateMin; none at the end.
  const note = (line: string): void => ctx.progress.line(line);
  const awake = o.awake === undefined ? makeAwake(o.projectDir, run.id, cfg.awakeAtGateMin, note, o.awakeIo ?? realAwakeIo()) : legacyAwake(o.awake, note);
  // Defect 155: the hold of the step starts first; the leftover holds of the project stop after the overlap, never the new one.
  const sweepLater = setTimeout(() => sweepAwake(o.projectDir, o.awakeIo?.kill, awake.held?.() ?? []), AWAKE_OVERLAP_MS);
  sweepLater.unref();
  const sweepNow = (): void => {
    clearTimeout(sweepLater);
    sweepAwake(o.projectDir, o.awakeIo?.kill, awake.held?.() ?? []);
  };
  try {
    awake.step();
    before?.(ctx);
    const off = await markCheckAtStart(ctx);
    if (off === CANCELLED) {
      awake.stop();
      return 0;
    }
    let code: ExitCode;
    if (off !== null) {
      const outcome = await cleanupOffGate(ctx, off);
      code = outcome === "wait" ? 3 : outcome === "cancel" ? 0 : await runLoop(ctx);
    } else {
      if (afterMark !== undefined) {
        afterMark(ctx);
        writeRun(ctx.projectDir, ctx.run);
      }
      code = await runLoop(ctx);
    }
    if (code === 3 && run.status === "waiting") awake.gate();
    else awake.stop();
    return code;
  } catch (e) {
    if (run.status === "waiting") awake.gate();
    else awake.stop();
    throw e;
  } finally {
    sweepNow();
    prompter.close();
  }
}

/** A test's `awake` option: the old shape, one start and one stop. */
function legacyAwake(make: NonNullable<EngineOptions["awake"]>, note: (line: string) => void): Awake {
  let stop: (() => void) | null = null;
  return {
    step: () => {
      stop ??= make(note);
    },
    gate: () => undefined,
    stop: () => {
      stop?.();
      stop = null;
    },
  };
}

/** Refuses a dirty tree; `spec`, when given, is the approved spec file, which may change uncommitted (defer1 AC-4). */
export function refuseDirty(dir: string, when: string, spec: string | null = null): void {
  const dirty = dirtyPaths(dir).filter((p) => p !== spec);
  if (dirty.length === 0) return;
  throw new RunError(`The tree is not clean ${when}. Commit or stash these changes first:\n${dirty.map((p) => `  ${p}`).join("\n")}`, 1);
}

/** AC-50: names the locked run and its commands. */
export function lockRefusal(dir: string): RunError {
  const lock = readLock(dir);
  if (!lock) return new RunError(`A run lock exists (.claude/tmp/runs/lock) but cannot be read. Remove it with: ${commandName()} run --cancel`, 1);
  const state = lockedRunState(dir);
  return new RunError(
    [
      `Run ${lock.id} holds the lock (${state}); one run per repo.`,
      `  ${commandName()} run --resume ${lock.id}`,
      `  ${commandName()} run --status ${lock.id}`,
      `  ${commandName()} run --cancel ${lock.id}`,
    ].join("\n"),
    1
  );
}
