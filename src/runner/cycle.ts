/** The runner: walks the steps of one workflow in the order of the file; one task in, a commit or a stop for a human out. */
import { isCommitStep } from "../switchboard/words.js";
import type { Step } from "../switchboard/types.js";
import type { StopName } from "../switchboard/words.js";
import { uncommittedFiles } from "../guards/acceptance-mark.js";
import { allowedWarning } from "../guards/allowed-tests.js";
import { guardProblem, guardWarning } from "../guards/guard-check.js";
import { watchedChange } from "../guards/watch.js";
import { copySwitchboard } from "../journal/copy.js";
import { answerLine, appendLine, questionNotes, stepLine } from "../journal/journal.js";
import { markWarning } from "../journal/marks.js";
import { beforeStep, cleanRun } from "../guards/machine.js";
import { afterCall, beforeRole, type MoneyStop } from "./money.js";
import { start } from "./start.js";
import { wallUp } from "./wall-proof.js";
import { keepState } from "./state.js";
import { runStep } from "./steps.js";
import type { Answer, Basis, Deps, Job, Run, StepResult } from "./types.js";
import { uncheckedWarning } from "../guards/unchecked.js";
import { beforeCommit, fresh } from "../guards/writes.js";

const basis = (run: Run): Basis => ({ guaranteed: run.guaranteed, switchboard: run.switchboard });

/** `more.questions`: what the role of the step that stopped asked a human. `more.oldTests`: the old tests the program found changed. */
function stop(run: Run, name: StopName, reason: string, more: Pick<StepResult, "questions" | "oldTests"> = {}): Extract<Answer, { kind: "stop" }> {
  const tests = more.oldTests === undefined ? {} : { oldTests: more.oldTests };
  return { kind: "stop", name, questions: more.questions ?? [], reason, steps: run.records, warnings: [...new Set(run.warnings)], ...tests, ...basis(run) };
}

/** The stop `cost-limit`, with the spend, the limit and the unknown-cost steps when the run has a limit. */
const moneyStop = (run: Run, m: MoneyStop, more: Pick<StepResult, "questions" | "oldTests"> = {}): Answer => ({ ...stop(run, "cost-limit", m.reason, more), ...m.keys });

function done(run: Run): Answer {
  const unchecked = uncheckedWarning(run);
  if (unchecked !== null) {
    run.guaranteed = false;
    run.warnings.push(unchecked);
  }
  const left = uncommittedFiles(run.job.projectDir);
  const permitted = allowedWarning(run);
  const all = left.length > 0 ? [...run.warnings, ...permitted, `changed files are not committed: ${left.join(", ")}`] : [...run.warnings, ...permitted];
  const warnings = [...new Set(all)];
  const made = run.records.flatMap((r) => r.commit ?? []);
  return { kind: "done", commit: made.at(-1) ?? null, steps: run.records, warnings, ...basis(run) };
}

/** Where the task goes after a red step: the index of the step `onRed` names, or the stop. */
function goBack(run: Run, step: Step, result: StepResult): number | Answer {
  const reason = result.reason ?? "";
  const to = run.workflow.steps.findIndex((s) => s.step === step.onRed);
  // A stop at a red step says so in its answer: a story judges it differently from a stop for another reason.
  if (to === -1) return { ...stop(run, "blocked", reason, result), red: true };
  const attempts = run.attemptCap;
  if (run.attempt >= attempts) {
    const used = `all ${attempts} attempt${attempts === 1 ? " is" : "s are"} used and the step "${step.step}" is red: ${reason}`;
    return { ...stop(run, "attempts-used", used, result), red: true };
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
 * `settings.local.json` is also watched, key by key (`watch.ts`); this asks only whether its `disableAllHooks` or the guard itself went off.
 */
function guardLost(run: Run): string | null {
  if (!run.guaranteed) return null;
  const problem = guardProblem(run.job.projectDir);
  if (problem === null) return null;
  run.guaranteed = false;
  return `the guard of the switchboard went off during the run (${problem})`;
}

/** A step that ended ok is not run again after a stop that its end did not cause: the run goes on with the next one. */
function restartAfter(run: Run, at: number, result: StepResult): void {
  if (result.outcome === "ok") run.restartAt = at + 1;
}

/** Did a signal end the step? A stop that the program made after the call (a role broke the rules of writes) wins over a signal. */
function signalEnded(run: Run, result: StepResult): boolean {
  const programStop = result.outcome === "old-test" || result.outcome === "blocked";
  return run.job.signal?.aborted === true && !programStop;
}

/** What follows a step: the index of the next one, or the answer. Nothing runs between this check and the next step. */
function decide(run: Run, at: number, step: Step, result: StepResult): number | Answer {
  if (result.outcome === "aborted" || signalEnded(run, result)) {
    run.warnings.push(...questionNotes(result));
    restartAfter(run, at, result);
    return { kind: "aborted", steps: run.records, warnings: [...new Set(run.warnings)], ...basis(run) };
  }
  const changed = changeStop(run, at, result);
  if (changed !== null) return changed;
  if (result.outcome === "ok") return at + 1;
  if (result.outcome === "cost-limit") return moneyStop(run, afterCall(run, result.reason ?? ""), result);
  return result.outcome === "red" ? goBack(run, step, result) : stop(run, result.outcome, result.reason ?? "", result);
}

/** The stop when a rule file changed or the guard went off during the step; null when none did. */
function changeStop(run: Run, at: number, result: StepResult): Answer | null {
  // Both are told when both happened: a change of `.claude/settings.json` or of `disableAllHooks` is a changed rule file and a guard that went off.
  const guard = guardLost(run);
  const changed = [watchedChange(run.job.projectDir, run.watched) ?? lockLost(run), guard].filter((r) => r !== null).join("; ") || null;
  if (changed === null) return null;
  restartAfter(run, at, result);
  return stop(run, "blocked", changed, result);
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

/** The answer, after the state of the run says how it ended and which step a resume goes on with. */
function ended(run: Run, at: number, answer: Answer): Answer {
  const restart = run.restartAt ?? at;
  run.restartAt = undefined;
  keepState(run, restart, answer);
  return answer;
}

/** Each step ends with a line in the journal, before anything else can go wrong; and with the state of the run. */
async function walk(run: Run, deps: Deps, from: number): Promise<Answer> {
  let at = from;
  keepState(run, at, null);
  const early = run.earlyStop;
  if (early !== undefined) return ended(run, at, stop(run, early.name, early.reason, early));
  for (let step = run.workflow.steps[at]; step !== undefined; step = run.workflow.steps[at]) {
    // No step, and so no commit, runs after the lock is lost.
    const gone = lockLost(run);
    if (gone !== null) return ended(run, at, stop(run, "blocked", gone));
    const next = await oneStep(run, at, step, deps);
    if (typeof next !== "number") return ended(run, at, next);
    at = next;
    keepState(run, at, null);
  }
  return ended(run, run.workflow.steps.length, endCheck(run) ?? done(run));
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
  // A step with a role starts only when money is left; a step with no role runs whatever the spend.
  const poor = step.role === undefined ? null : beforeRole(run, step.step);
  if (poor !== null) return moneyStop(run, poor);
  const began = Date.now();
  // A step is at work: a kill from here on leaves the changes of this step's role in the work tree.
  run.atWork = true;
  keepState(run, at, null);
  const ran = await runStep(run, step, deps);
  run.atWork = false;
  // What the step left alive is killed before anything else can start.
  const notes = [...before.warnings, ...cleanRun(run, deps, "check")];
  const result = notes.length === 0 ? ran : { ...ran, warnings: [...(ran.warnings ?? []), ...notes] };
  const record = { step: step.step, attempt: run.attempt, ...result };
  run.records.push(record);
  const line = stepLine(run, step, record, { seconds: Math.round((Date.now() - began) / 1000), load: before.load });
  keepLine(run, line);
  // The state is written at once, before anything else can fail: a kill after a commit must not hide it.
  keepState(run, result.outcome === "ok" ? at + 1 : at, null);
  deps.onStep?.(line);
  return after(run, at, step, result);
}

/** The line of the step goes to the journal; a journal that cannot be written is a warning. */
function keepLine(run: Run, line: object): void {
  const lost = run.job.journal === undefined ? null : tryAppend(run.job.journal, line);
  if (lost !== null && !run.warnings.includes(lost)) run.warnings.push(lost);
}

/** The commit step looks at what commands changed. A workflow with no commit step has none, so the same look is here, before `done`. */
function endCheck(run: Run): Answer | null {
  if (run.workflow.steps.some(isCommitStep)) return null;
  const { stop: found, warnings } = beforeCommit(run);
  fresh(run, warnings);
  return found === null ? null : stop(run, found.outcome === "old-test" ? "old-test" : "blocked", found.reason ?? "", found);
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
  const { job } = run;
  // The warning of the guard of this start, not an old note of a part of the run before.
  const off = guardProblem(job.projectDir);
  if (off === null) return;
  const warning = guardWarning(off);
  if (job.journal !== undefined) tryAppend(job.journal, { type: "start", time: new Date().toISOString(), task: job.task.id, workflow: job.workflow, guaranteed: false, warning });
  deps.onStart?.(warning);
}

/**
 * The steps, then the end of the run in any way (done, stop, aborted by a signal, a throw): what is still alive with the
 * mark of the run is killed, and what this says is in the answer.
 */
async function walkAndClean(run: Run, deps: Deps, from: number): Promise<Answer> {
  // A second Ctrl-C ends the program at once: the `exit` event is the last chance for the cleanup.
  const onExit = (): void => void cleanRun(run, deps, "end");
  process.once("exit", onExit);
  let answer: Answer;
  try {
    answer = await walk(run, deps, from);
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

/** The steps from `from` on, after the start checks: a first start, or a resume that built its own run. */
export async function continueWorkflow(run: Run, deps: Deps, from: number): Promise<Answer> {
  const { job } = run;
  if (job.signal?.aborted === true) return { kind: "aborted", steps: [], warnings: [...new Set(run.warnings)], ...basis(run) };
  say(run, deps);
  // After the start checks and before the first step; a copy that fails is a warning.
  copySwitchboard(run);
  const answer = await walkAndClean(run, deps, from);
  if (answer.kind !== "refused") addMarks(answer.warnings, job.projectDir, run.base);
  const lost = job.journal === undefined || answer.kind === "refused" ? null : tryAppend(job.journal, answerLine(job, answer));
  if (lost !== null && answer.kind !== "refused" && !answer.warnings.includes(lost)) answer.warnings.push(lost);
  return answer;
}

export async function runWorkflow(job: Job, deps: Deps): Promise<Answer> {
  const started = start(job, deps);
  if (!started.ok) return { kind: "refused", reasons: started.reasons };
  const walled = await wallUp(started.run, deps);
  if (walled !== null) return { kind: "refused", reasons: walled };
  try {
    return await continueWorkflow(started.run, deps, 0);
  } finally {
    started.run.wall?.close();
  }
}
