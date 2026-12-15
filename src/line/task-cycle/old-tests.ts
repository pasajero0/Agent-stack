/**
 * Rule of old tests: a test file that exists at the base is not touched at all. Added lines are no safe change: an old
 * test is switched off by added lines only (a comment, a return, a mock). New tests go into new files. The paths come
 * from the diff of git, so line endings and filters cause no false stop.
 */
import { join } from "node:path";
import { existsOnRef } from "../../run/adapters/git/git.js";
import { isTestFile, kindOf } from "../../run/blocks/check/frozen-config.js";
import { named } from "../../run/blocks/check/frozen-manifest.js";

/** One line for each old test file in the diff: deleted, or changed. */
export function oldTestChanges(dir: string, base: string, testGlobs: string[], diff: string[]): string[] {
  return diff
    .filter((p) => isTestFile(testGlobs, p) && existsOnRef(dir, base, p))
    .map((p) => `${kindOf(join(dir, p)) === "gone" ? "deleted" : "changed"} old test file ${named(p)}`);
}
