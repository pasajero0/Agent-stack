/**
 * What gate:accept says about deferred tasks (defer1 AC-2): which ids the final check runs, and the card lines.
 * Pure functions of the run file, so the task mode and the card share one answer.
 */
import type { RunFile, RunTask } from "../types.js";

const isFix = (id: string): boolean => /^F\d+$/.test(id);

/** The plan tasks (no fix task), in plan order. */
const planTasks = (run: RunFile): RunTask[] => run.tasks.filter((t) => !isFix(t.id));

/** The ids of the deferred tasks, in plan order. */
export const deferredIds = (run: RunFile): string[] => run.tasks.filter((t) => t.deferred !== undefined).map((t) => t.id);

/** The plan tasks that are not deferred, in plan order: the ids the final check and a fix task's verify run. */
export const verifyIds = (run: RunFile): string[] => planTasks(run).filter((t) => t.deferred === undefined).map((t) => t.id);

/** True when the plan has tasks and every one is deferred. */
export const everyTaskDeferred = (run: RunFile): boolean => {
  const plan = planTasks(run);
  return plan.length > 0 && plan.every((t) => t.deferred !== undefined);
};

/** The title count: `3 task(s)`, or `3 task(s), 1 deferred` when a task is deferred. */
export function taskCount(run: RunFile): string {
  const d = deferredIds(run).length;
  return `${run.tasks.length} task(s)${d > 0 ? `, ${d} deferred` : ""}`;
}

/** One deferred task's card line. */
export function deferredLine(t: RunTask): string {
  const d = t.deferred;
  if (d === undefined) return "";
  const patch = d.patch === null ? "no changes to keep" : `patch ${d.patch}`;
  return `${t.id}: deferred (${d.limitReason}): ${d.reason}; attempts ${t.attempts}; ${patch}`;
}

/** The final check line's scope: `(every task)`, or the left-out ids when a task is deferred. */
export function finalScope(run: RunFile): string {
  const d = deferredIds(run);
  return d.length === 0 ? "(every task)" : `(left out, deferred: ${d.join(", ")})`;
}
