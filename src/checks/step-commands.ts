/**
 * What a step runs, and what a role and a `{files}` command see, for one job. A job of a story leaves out commands that the
 * switchboard keeps for the end, and may have a review base. Each place that needs one of these facts asks here.
 */
import { TASK_VERIFY } from "../switchboard/words.js";
import type { Job, Run } from "../runner/types.js";

/**
 * The names of the `run` list of a step that run for this job. A left-out name is not run. The step keeps all its names when
 * leaving them out would leave it nothing to run: no name at all, or only `task-verify` for a task with no verify command.
 */
export function stepNames(names: readonly string[], job: Pick<Job, "leaveOut" | "task">): string[] {
  const out = job.leaveOut ?? [];
  const kept = names.filter((n) => !out.includes(n));
  const noVerify = job.task.verify.trim() === "";
  const nothing = kept.length === 0 || (noVerify && kept.every((n) => n === TASK_VERIFY));
  return nothing ? [...names] : kept;
}

/** The commit from which a role that reads sees the work, and from which `{files}` are the changed files. The guards keep `run.base`. */
export const seenFrom = (run: Run): string => run.job.reviewBase ?? run.base;

/**
 * The commands that a step of the workflow leaves out and no step runs: the reader is told they wait for the end of the story.
 * Undefined for a usual run (nothing left out), so that its prompt stays as it was.
 */
export function leftToEnd(run: Run): string[] | undefined {
  if ((run.job.leaveOut ?? []).length === 0) return undefined;
  const steps = run.workflow.steps.map((s) => ({ all: s.run ?? [], kept: stepNames(s.run ?? [], run.job) }));
  const kept = new Set(steps.flatMap((s) => s.kept));
  return [...new Set(steps.flatMap((s) => s.all.filter((n) => !s.kept.includes(n) && !kept.has(n))))];
}
