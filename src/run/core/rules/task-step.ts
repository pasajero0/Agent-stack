/** The task step pattern, built once from the task steps list: `<step>:<task id>`. */
import { TASK_STEPS, type TaskStep } from "../config/lists.js";

const TASK_STEP = new RegExp(`^(${TASK_STEPS.join("|")}):(.+)$`);

/** Splits a step name into its task step kind and task id; null when it is not a task step. */
export function parseTaskStep(step: string): { kind: TaskStep; task: string } | null {
  const m = TASK_STEP.exec(step);
  if (!m) return null;
  const kind = TASK_STEPS.find((k) => k === m[1]);
  const task = m[2];
  return kind === undefined || task === undefined ? null : { kind, task };
}
