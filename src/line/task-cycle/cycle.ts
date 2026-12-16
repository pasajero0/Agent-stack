/** task-cycle: walks the steps of one pipeline in the order of the file; one task in, a commit or a stop for a human out. */
import { dirtyPaths } from "../../run/adapters/git/git.js";
import type { Step } from "../switchboard/types.js";
import type { StopName } from "../switchboard/words.js";
import { isMarkPath } from "./acceptance-mark.js";
import { guardProblem } from "./guard-check.js";
import { watchedChange } from "./guards.js";
import { copySwitchboard } from "./copy.js";
import { answerLine, appendLine, questionNotes, stepLine } from "./journal.js";
import { markWarning } from "./marks.js";
import { beforeStep, cleanRun } from "./machine.js";
import { start } from "./start.js";
import { runStep } from "./steps.js";
import type { Answer, Basis, Deps, Job, Run, StepResult } from "./types.js";
import { uncheckedWarning } from "./unchecked.js";
import { beforeCommit, fresh } from "./writes.js";

const basis = (run: Run): Basis => ({ guaranteed: run.guaranteed, switchboard: run.switchboard });

/** `questions`: what the role of the step that stopped asked a human; empty when no role asked. */
function stop(run: Run, name: StopName, reason: string, questions: string[] = []): Answer {
  return { kind: "stop", name, questions, reason, steps: run.records, warnings: [...new Set(run.warnings)], ...basis(run) };
}

function done(run: Run): Answer {
  const unchecked = uncheckedWarning(run);
  if (unchecked !== null) {
    run.guaranteed = false;
    run.warnings.push(unchecked);
  }
  const left = dirtyPaths(run.job.projectDir).filter((p) => !isMarkPath(p));
  const all = left.length > 0 ? [...run.warnings, `changed files are not committed: ${left.join(", ")}`] : run.warnings;
  const warnings = [...new Set(all)];
  const made = run.records.flatMap((r) => r.commit ?? []);
  return { kind: "done", commit: made.at(-1) ?? null, steps: run.records, warnings, ...basis(run) };
}

/** Where the task goes after a red step: the index of the step `onRed` names, or the stop. */
function goBack(run: Run, step: Step, result: StepResult): number | Answer {
  const reason = result.reason ?? "";
  const to = run.pipeline.steps.findIndex((s) => s.step === step.onRed);
  if (to === -1) return stop(run, "blocked", reason, result.questions);
  const attempts = run.pipeline.attempts ?? 1;
  if (run.attempt >= attempts) {
    const used = `all ${attempts} attempt${attempts === 1 ? " is" : "s are"} used and the step "${step.step}" is red: ${reason}`;
    return stop(run, "attempts-used", used, result.questions);
  }
  run.attempt++;
  run.feedback = reason;
  return to;
}

/** Why the run no longer holds its lock; null while it does, or when the run has no lock (a test without one). */
function lockLost(run: Run): string | null {
  return run.job.held?.() ?? null;
}

/**
 * Why the guard of the switchboard went off during the run; null while it is on, or when the run started with it off.
 * `settings.local.json` is asked, not watched by its bytes: Claude Code writes it when a human approves a permission.
 */
function guardLost(run: Run): string | null {
  if (!run.guaranteed) return null;
  const problem = guardProblem(run.job.projectDir);
  if (problem === null) return null;
  run.guaranteed = false;
  return `the guard of the switchboard went off during the run (${problem})`;
}

/** What follows a step: the index of the next one, or the answer. Nothing runs between this check and the next step. */
function decide(run: Run, at: number, step: Step, result: StepResult): number | Answer {
  if (run.job.signal?.aborted === true || result.outcome === "aborted") {
    run.warnings.push(...questionNotes(result));
    return { kind: "aborted", steps: run.records, warnings: [...new Set(run.warnings)], ...basis(run) };
  }
  const changed = watchedChange(run.job.projectDir, run.watched) ?? lockLost(run) ?? guardLost(run);
  if (changed !== null) return stop(run, "blocked", changed, result.questions);
  if (result.outcome === "ok") return at + 1;
  return result.outcome === "red" ? goBack(run, step, result) : stop(run, result.outcome, result.reason ?? "", result.questions);
}

/** The questions of a step go into the stop when this step stops the task, and into the aborted answer; when the task goes on they are warnings. */
function after(run: Run, at: number, step: Step, result: StepResult): number | Answer {
  const next = decide(run, at, step, result);
  if (typeof next === "number") run.warnings.push(...questionNotes(result));
  return next;
}

/** A journal that cannot be written must not lose the answer: the failure is a warning, never an error. */
function tryAppend(file: string, line: object): string | null {
  try {
    appendLine(file, line);
    return null;
  } catch (e) {
    return `the journal could not be written (${e instanceof Error ? e.message : String(e)})`;
  }
}

/** Each step ends with a line in the journal, before anything else can go wrong. */
async function walk(run: Run, deps: Deps): Promise<Answer> {
  let at = 0;
  for (let step = run.pipeline.steps[at]; step !== undefined; step = run.pipeline.steps[at]) {
    // No step, and so no commit, runs after the lock is lost.
    const gone = lockLost(run);
    if (gone !== null) return stop(run, "blocked", gone);
    const next = await oneStep(run, at, step, deps);
    if (typeof next !== "number") return next;
    at = next;
  }
  return endCheck(run) ?? done(run);
}

/** The load before a step, the step, the cleanup after it, its line in the journal; then what follows. */
async function oneStep(run: Run, at: number, step: Step, deps: Deps): Promise<number | Answer> {
  // The machine: one reading of the load; a load above maxLoad waits, or stops the run before the step.
  const before = await beforeStep(run, deps);
  if (before.kind === "aborted") return { kind: "aborted", steps: run.records, warnings: [...new Set(run.warnings)], ...basis(run) };
  if (before.kind === "blocked") return stop(run, "blocked", before.reason);
  // The wait may have been long: no step, and so no commit, runs when the lock was lost during it.
  const gone = lockLost(run);
  if (gone !== null) return stop(run, "blocked", gone);
  const began = Date.now();
  const ran = await runStep(run, step, deps);
  // What the step left alive is killed before anything else can start.
  const notes = [...before.warnings, ...cleanRun(run, deps, "check")];
  const result = notes.length === 0 ? ran : { ...ran, warnings: [...(ran.warnings ?? []), ...notes] };
  const record = { step: step.step, attempt: run.attempt, ...result };
  run.records.push(record);
  const line = stepLine(run, step, record, { seconds: Math.round((Date.now() - began) / 1000), load: before.load });
  const lost = run.job.journal === undefined ? null : tryAppend(run.job.journal, line);
  if (lost !== null && !run.warnings.includes(lost)) run.warnings.push(lost);
  deps.onStep?.(line);
  return after(run, at, step, result);
}

/** The commit step looks at what commands changed. A pipeline with no commit step has none, so the same look is here, before `done`. */
function endCheck(run: Run): Answer | null {
  if (run.pipeline.steps.some((s) => s.role === undefined && s.run === undefined)) return null;
  const { stop: found, warnings } = beforeCommit(run);
  fresh(run, warnings);
  return found === null ? null : stop(run, found.outcome === "old-test" ? "old-test" : "blocked", found.reason ?? "");
}

/** The files that this task marked for deletion, as a note of the answer. The answer must not be lost for a note: a throw is a warning. */
function addMarks(warnings: string[], dir: string, base: string): void {
  let marks: string[];
  try {
    marks = markWarning(dir, base);
  } catch (e) {
    marks = [`the marks for deletion could not be read (${e instanceof Error ? e.message : String(e)})`];
  }
  warnings.push(...marks.filter((w) => !warnings.includes(w)));
}

/** The guard is off: say it before the first step, on the screen and as the first line of the journal, so a crash does not lose it. */
function say(run: Run, deps: Deps): void {
  const warning = run.warnings[0];
  if (run.guaranteed || warning === undefined) return;
  const { job } = run;
  if (job.journal !== undefined) tryAppend(job.journal, { type: "start", time: new Date().toISOString(), task: job.task.id, pipeline: job.pipeline, guaranteed: false, warning });
  deps.onStart?.(warning);
}

/**
 * The steps, then the end of the run in any way (done, stop, aborted by a signal, a throw): what is still alive with the
 * mark of the run is killed, and what this says is in the answer.
 */
async function walkAndClean(run: Run, deps: Deps): Promise<Answer> {
  // A second Ctrl-C ends the program at once: the `exit` event is the last chance for the cleanup.
  const onExit = (): void => void cleanRun(run, deps, "end");
  process.once("exit", onExit);
  let answer: Answer;
  try {
    answer = await walk(run, deps);
  } catch (e) {
    cleanRun(run, deps, "end");
    throw e;
  } finally {
    process.off("exit", onExit);
  }
  const ended = cleanRun(run, deps, "end");
  // The end cleanup may have added a warning to the run (the list that cannot be read).
  if (answer.kind !== "refused") answer.warnings.push(...[...new Set([...ended, ...run.warnings])].filter((w) => !answer.warnings.includes(w)));
  return answer;
}

export async function taskCycle(job: Job, deps: Deps): Promise<Answer> {
  const started = start(job, deps);
  if (!started.ok) return { kind: "refused", reasons: started.reasons };
  if (job.signal?.aborted === true) return { kind: "aborted", steps: [], warnings: [...new Set(started.run.warnings)], ...basis(started.run) };
  say(started.run, deps);
  // After the start checks and before the first step; a copy that fails is a warning.
  copySwitchboard(started.run);
  const answer = await walkAndClean(started.run, deps);
  if (answer.kind !== "refused") addMarks(answer.warnings, job.projectDir, started.run.base);
  const lost = job.journal === undefined || answer.kind === "refused" ? null : tryAppend(job.journal, answerLine(job, answer));
  if (lost !== null && answer.kind !== "refused" && !answer.warnings.includes(lost)) answer.warnings.push(lost);
  return answer;
}
