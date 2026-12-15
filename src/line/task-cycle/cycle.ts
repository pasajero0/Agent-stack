/** task-cycle: walks the steps of one pipeline in the order of the file; one task in, a commit or a stop with a question out. */
import { dirtyPaths } from "../../run/adapters/git/git.js";
import type { Step } from "../switchboard/types.js";
import type { StopName } from "../switchboard/words.js";
import { watchedChange } from "./guards.js";
import { answerLine, appendLine, stepLine } from "./journal.js";
import { markWarning } from "./marks.js";
import { start } from "./start.js";
import { runStep } from "./steps.js";
import type { Answer, Deps, Job, Run, StepResult } from "./types.js";
import { beforeCommit, fresh } from "./writes.js";

function stop(run: Run, name: StopName, reason: string): Answer {
  const listed = run.pipeline.stops.find((s) => s.name === name)?.question.trim();
  const question = listed || `The task stopped (${name}) and cannot go on. What now?`;
  return { kind: "stop", name, question, reason, steps: run.records, warnings: [...new Set(run.warnings)] };
}

function done(run: Run): Answer {
  const left = dirtyPaths(run.job.projectDir);
  const all = left.length > 0 ? [...run.warnings, `changed files are not committed: ${left.join(", ")}`] : run.warnings;
  const warnings = [...new Set(all)];
  const made = run.records.flatMap((r) => r.commit ?? []);
  return { kind: "done", commit: made.at(-1) ?? null, steps: run.records, warnings };
}

/** Where the task goes after a red step: the index of the step `onRed` names, or the stop. */
function goBack(run: Run, step: Step, reason: string): number | Answer {
  const to = run.pipeline.steps.findIndex((s) => s.step === step.onRed);
  if (to === -1) return stop(run, "blocked", reason);
  if (run.attempt >= (run.pipeline.attempts ?? 1)) return stop(run, "attempts-used", reason);
  run.attempt++;
  run.feedback = reason;
  return to;
}

/** Why the run no longer holds its lock; null while it does, or when the run has no lock (a test without one). */
function lockLost(run: Run): string | null {
  return run.job.held?.() ?? null;
}

/** What follows a step: the index of the next one, or the answer. Nothing runs between this check and the next step. */
function after(run: Run, at: number, step: Step, result: StepResult): number | Answer {
  if (run.job.signal?.aborted === true || result.outcome === "aborted") return { kind: "aborted", steps: run.records, warnings: [...new Set(run.warnings)] };
  const changed = watchedChange(run.job.projectDir, run.watched) ?? lockLost(run);
  if (changed !== null) return stop(run, "blocked", changed);
  if (result.outcome === "ok") return at + 1;
  const reason = result.reason ?? "";
  return result.outcome === "red" ? goBack(run, step, reason) : stop(run, result.outcome, reason);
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
    const began = Date.now();
    const result = await runStep(run, step, deps);
    const record = { step: step.step, attempt: run.attempt, ...result };
    run.records.push(record);
    const line = stepLine(run, step, record, Math.round((Date.now() - began) / 1000));
    const lost = run.job.journal === undefined ? null : tryAppend(run.job.journal, line);
    if (lost !== null && !run.warnings.includes(lost)) run.warnings.push(lost);
    deps.onStep?.(line);
    const next = after(run, at, step, result);
    if (typeof next !== "number") return next;
    at = next;
  }
  return endCheck(run) ?? done(run);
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

export async function taskCycle(job: Job, deps: Deps): Promise<Answer> {
  const started = start(job, deps);
  if (!started.ok) return { kind: "refused", reasons: started.reasons };
  if (job.signal?.aborted === true) return { kind: "aborted", steps: [], warnings: [] };
  const answer = await walk(started.run, deps);
  if (answer.kind !== "refused") addMarks(answer.warnings, job.projectDir, started.run.base);
  const lost = job.journal === undefined || answer.kind === "refused" ? null : tryAppend(job.journal, answerLine(job, answer));
  if (lost !== null && answer.kind !== "refused" && !answer.warnings.includes(lost)) answer.warnings.push(lost);
  return answer;
}
