/**
 * The ids the driver gives its own tasks (ADR 0015, D2): `task-1` and the fixes `fix-<k>`. Old run files hold `Q1`
 * and `F<k>`; the driver reads both. This file imports nothing.
 */

/** The one task of a new task run. */
export const TASK_ID = "task-1";
const OLD_TASK_ID = "Q1";

const FIX_ID = /^(?:fix-|F)(\d+)$/;

/** The id of fix `k`. */
export const fixId = (k: number): string => `fix-${k}`;

/** True for a fix: `fix-<k>`, or `F<k>` of an old run. */
export const isFixId = (id: string): boolean => FIX_ID.test(id);

/** The `k` of a fix id; NaN for any other id. */
export const fixNumber = (id: string): number => Number(FIX_ID.exec(id)?.[1] ?? NaN);

/** A task commit is a sha: not null, not "empty" (an empty diff). The one rule for a committed task (ADR 0019). */
export function hasTaskCommit<T extends { commit: string | null }>(t: T): t is T & { commit: string } {
  return t.commit !== null && t.commit !== "empty";
}

/** A task is done when it has any commit value, "empty" too; hasTaskCommit does not count "empty". */
export const isTaskDone = (t: { commit: string | null }): t is { commit: string } => t.commit !== null;

/** True for an id that is the driver's: a plan sub-task cannot have it. */
export const isReservedId = (id: string): boolean => id === TASK_ID || id === OLD_TASK_ID || isFixId(id);
