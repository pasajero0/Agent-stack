/**
 * What a step runs, and what a role and a `{files}` command see, for one job. A job of a story leaves out commands that the
 * switchboard keeps for the end, and may have a review base. Each place that needs one of these facts asks here.
 */
import { TASK_VERIFY } from "../switchboard/words.js";
import type { Workflow } from "../switchboard/types.js";
import type { Job, Run } from "../runner/types.js";

/** What the rules of a step need of a job. */
export interface StepJob {
  leaveOut?: readonly string[] | undefined;
  task: { verify: string };
}

/**
 * The names of the `run` list of a step that run for this job. A left-out name is not run. The step keeps all its names when
 * leaving them out would leave it nothing to run: no name at all, or only `task-verify` for a task with no verify command.
 */
export function stepNames(names: readonly string[], job: StepJob): string[] {
  const out = job.leaveOut ?? [];
  const kept = names.filter((n) => !out.includes(n));
  const noVerify = job.task.verify.trim() === "";
  const nothing = kept.length === 0 || (noVerify && kept.every((n) => n === TASK_VERIFY));
  return nothing ? [...names] : kept;
}

/** The steps that run only the command of the task, for a task with no verify: they could run nothing. The one rule of `start` and of a story. */
export const onlyVerifySteps = (workflow: Workflow, job: StepJob) =>
  workflow.steps.filter((s) => s.run !== undefined && s.run.length > 0 && stepNames(s.run, job).every((r) => r === TASK_VERIFY));

/** The commit from which a role that reads sees the work, and from which `{files}` are the changed files. The guards keep `run.base`. */
export const seenFrom = (run: Run): string => run.job.reviewBase ?? run.base;

/** The name is a command whose whole text is the verify of the task: the step that runs the verify runs it, so it is not left to the end. */
function isTheVerify(run: Run, name: string): boolean {
  const verify = run.job.task.verify.trim();
  const texts = run.commands.get(name) ?? [];
  return verify !== "" && texts.length === 1 && texts[0]!.trim() === verify;
}

/**
 * The commands that a step of the workflow leaves out and no step runs: the reader is told they wait for the end of the story.
 * A command that is the verify of the task is not named. Undefined for a usual run (nothing left out), so that its prompt stays as it was.
 */
export function leftToEnd(run: Run): string[] | undefined {
  if ((run.job.leaveOut ?? []).length === 0) return undefined;
  const steps = run.workflow.steps.map((s) => ({ all: s.run ?? [], kept: stepNames(s.run ?? [], run.job) }));
  const kept = new Set(steps.flatMap((s) => s.kept));
  return [...new Set(steps.flatMap((s) => s.all.filter((n) => !s.kept.includes(n) && !kept.has(n) && !isTheVerify(run, n))))];
}
