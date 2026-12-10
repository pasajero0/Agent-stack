/**
 * What gate:accept says about deferred tasks (defer1 AC-2): which ids the final check runs, and the card lines;
 * and each task's test change lines. Pure functions of the run file, so the story mode and the card share one answer.
 */
import { isFixId } from "../../core/rules/task-ids.js";
import type { RunFile, CycleRecord } from "../../core/types/types.js";

/** The records of the plan's sub-tasks (no fix), in plan order. */
const planSubtasks = (run: RunFile): CycleRecord[] => run.tasks.filter((t) => !isFixId(t.id));

/** The ids of the deferred tasks, in plan order. */
export const deferredIds = (run: RunFile): string[] => run.tasks.filter((t) => t.deferred !== undefined).map((t) => t.id);

/** The plan tasks that are not deferred, in plan order: the ids the final check and a fix task's verify run. */
export const verifyIds = (run: RunFile): string[] => planSubtasks(run).filter((t) => t.deferred === undefined).map((t) => t.id);

/** True when the plan has tasks and every one is deferred. */
const everyTaskDeferred = (run: RunFile): boolean => {
  const plan = planSubtasks(run);
  return plan.length > 0 && plan.every((t) => t.deferred !== undefined);
};

/** The title count: `3 task(s)`, or `3 task(s), 1 deferred` when a task is deferred. */
export function taskCount(run: RunFile): string {
  const d = deferredIds(run).length;
  return `${run.tasks.length} task(s)${d > 0 ? `, ${d} deferred` : ""}`;
}

/** One deferred task's card line. */
export function deferredLine(t: CycleRecord): string {
  const d = t.deferred;
  if (d === undefined) return "";
  const patch = d.patch === null ? "no changes to keep" : `patch ${d.patch}`;
  return `${t.id}: deferred (${d.limitReason}): ${d.reason}; attempts ${t.attempts}; ${patch}`;
}

/** The card line when no final check ran because every plan task is deferred; empty otherwise. */
export const allDeferredLines = (run: RunFile): string[] =>
  everyTaskDeferred(run) ? ["Final check: none (every task is deferred)"] : [];

/**
 * After a fix task the final check is skipped on purpose: one line says why and what ran instead (the fix task's
 * checks, with their commands and exits); empty when the last task is not a fix task. No colon after "check", so
 * the line is not counted as a final check result.
 */
export function fixSkipLines(run: RunFile): string[] {
  const last = run.tasks.at(-1);
  if (last === undefined || !isFixId(last.id)) return [];
  const ran = last.checks.filter((c) => !c.skipped).map((c) => `${c.cmd} → ${c.exit}`).join("; ");
  return [`Final check skipped after fix task ${last.id}: its own checks cover every task's verify; ran instead: ${ran || "none"}`];
}

/**
 * One task's test change lines, kept whole on the card: the changes the human allowed (AC-66), the changes the
 * implementer listed with a reason (Q1), and the test runner config changes that passed (defect 58).
 */
export const testChangeLines = (t: CycleRecord): string[] => [
  ...t.allowedChanges.map((c) => `${t.id} test change allowed: ${c}`),
  ...(t.listedChanges ?? []).map((c) => `${t.id} test change listed: ${c}`),
  ...(t.passedChanges ?? []).map((c) => `${t.id} ${c}`),
];

/** The final check line's scope: `(every task)`, or the left-out ids when a task is deferred. */
export function finalScope(run: RunFile): string {
  const d = deferredIds(run);
  return d.length === 0 ? "(every task)" : `(left out, deferred: ${d.join(", ")})`;
}
