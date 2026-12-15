/** task-cycle: walks the steps of one pipeline in the order of the file; one task in, a commit or a stop with a question out. */
import { dirtyPaths } from "../../run/adapters/git/git.js";
import type { Step } from "../switchboard/types.js";
import type { StopName } from "../switchboard/words.js";
import { watchedChange } from "./guards.js";
import { start } from "./start.js";
import { runStep } from "./steps.js";
import type { Answer, Deps, Job, Run, StepResult } from "./types.js";

function stop(run: Run, name: StopName, reason: string): Answer {
  const listed = run.pipeline.stops.find((s) => s.name === name)?.question.trim();
  const question = listed || `The task stopped (${name}) and cannot go on. What now?`;
  return { kind: "stop", name, question, reason, steps: run.records };
}

function done(run: Run): Answer {
  const left = dirtyPaths(run.job.projectDir);
  const warnings = left.length > 0 ? [...run.warnings, `changed files are not committed: ${left.join(", ")}`] : run.warnings;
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

/** What follows a step: the index of the next one, or the answer. Nothing runs between this check and the next step. */
function after(run: Run, at: number, step: Step, result: StepResult): number | Answer {
  if (run.job.signal?.aborted === true || result.outcome === "aborted") return { kind: "aborted", steps: run.records };
  const changed = watchedChange(run.job.projectDir, run.watched);
  if (changed !== null) return stop(run, "blocked", changed);
  if (result.outcome === "ok") return at + 1;
  const reason = result.reason ?? "";
  return result.outcome === "red" ? goBack(run, step, reason) : stop(run, result.outcome, reason);
}

export async function taskCycle(job: Job, deps: Deps): Promise<Answer> {
  const started = start(job);
  if (!started.ok) return { kind: "refused", reasons: started.reasons };
  const { run } = started;
  if (job.signal?.aborted === true) return { kind: "aborted", steps: [] };
  let at = 0;
  for (let step = run.pipeline.steps[at]; step !== undefined; step = run.pipeline.steps[at]) {
    const result = await runStep(run, step, deps);
    run.records.push({ step: step.step, attempt: run.attempt, ...result });
    const next = after(run, at, step, result);
    if (typeof next !== "number") return next;
    at = next;
  }
  return done(run);
}
