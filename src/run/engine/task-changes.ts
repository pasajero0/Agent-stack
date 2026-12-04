/**
 * A task's changes to frozen tests, check configs and package manifests since its base (AC-66): the ones the
 * human has not allowed, the test runner config changes that passed (defect 58), and the feedback text. It lives
 * here because `frozen.ts` is over the 300-line limit (ADR 0012).
 */
import type { RunTask } from "../types.js";
import { passedConfigChanges, testChanges } from "./frozen.js";

/** The task's changes the human has not allowed (AC-66). */
export function newChanges(dir: string, task: RunTask, testGlobs: string[]): string[] {
  if (task.taskBase === null) return [];
  return testChanges(dir, task.taskBase, testGlobs).filter((c) => !task.allowedChanges.includes(c));
}

/** The task's test runner config changes that passed without a stop (defect 58). */
export function newPassedChanges(dir: string, task: RunTask, testGlobs: string[]): string[] {
  return task.taskBase === null ? [] : passedConfigChanges(dir, task.taskBase, testGlobs);
}

/** The feedback and gate text for the changes (AC-66). */
export function testChangesText(changes: string[]): string {
  return [
    "The task weakened tests it found, or changed a check config, a script or a dependency. Restore them, or return TEST_CONFLICT if a test is wrong:",
    ...changes.map((c) => `- ${c}`),
  ].join("\n");
}
