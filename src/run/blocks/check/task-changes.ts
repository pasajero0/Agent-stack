/**
 * A task's changes to frozen tests, check configs and package manifests since its base (AC-66): the ones the
 * human has not allowed, the test runner config changes that passed (defect 58), and the feedback text. It lives
 * here because `frozen.ts` is over the 300-line limit (ADR 0012).
 */
import { git } from "../../../adapters/git/git.js";
import { removedAcTitles, type ListedChange } from "../../core/rules/listed-changes.js";
import type { CycleRecord } from "../../core/types/types.js";
import { passedConfigChanges, testChanges } from "./frozen.js";
import { named } from "./frozen-manifest.js";

/** The task's changes the human has not allowed (AC-66). */
export function newChanges(dir: string, task: CycleRecord, testGlobs: string[]): string[] {
  if (task.taskBase === null) return [];
  return testChanges(dir, task.taskBase, testGlobs).filter((c) => !task.allowedChanges.includes(c));
}

/**
 * Q1: the titles that name an AC id of the tests whose title or assertion changed, in the diff since the task base of
 * each listed test file. The driver reads the diff, not the text the implementer listed.
 */
export function pinnedTitles(dir: string, task: CycleRecord, listed: ListedChange[]): string[] {
  if (task.taskBase === null) return [];
  const files = new Set(listed.map((l) => named(l.test.trim().split(":")[0] ?? "")).filter((f) => f !== ""));
  const out: string[] = [];
  for (const f of files) {
    // Defect 127: the whole file as context, so a changed assertion is seen inside its test.
    const r = git(dir, ["diff", "--no-renames", "-U1000000", task.taskBase, "--", f]);
    if (r.ok) out.push(...removedAcTitles(r.stdout, f).map((t) => `${f}: ${t}`));
  }
  // Q1: a title the human allowed at gate:limit (answer a) stays allowed for the task's later attempts.
  return out.filter((t) => !task.allowedChanges.includes(t));
}

/** The task's test runner config changes that passed without a stop (defect 58). */
export function newPassedChanges(dir: string, task: CycleRecord, testGlobs: string[]): string[] {
  return task.taskBase === null ? [] : passedConfigChanges(dir, task.taskBase, testGlobs);
}

/** The feedback and gate text for the changes (AC-66). */
export function testChangesText(changes: string[]): string {
  return [
    "The task weakened tests it found, or changed a check config, a script or a dependency. Restore them, or return TEST_CONFLICT if a test is wrong:",
    ...changes.map((c) => `- ${c}`),
  ].join("\n");
}
