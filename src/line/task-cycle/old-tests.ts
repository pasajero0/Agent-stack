/**
 * Rule of old tests: a test file that exists at the base is not touched at all. Added lines are no safe change: an old
 * test is switched off by added lines only (a comment, a return, a mock). New tests go into new files. The paths come
 * from the diff of git, so line endings and filters cause no false stop. A human may allow a task to change named old
 * test files (`agent-stack resume --allow-test`); the permission is to change, never to delete or to replace. A file that
 * is allowed is skipped only while it is an ordinary file.
 */
import { join } from "node:path";
import { existsOnRef } from "../../run/adapters/git/git.js";
import { isTestFile, kindOf } from "../../run/blocks/check/frozen-config.js";
import { named } from "../../run/blocks/check/frozen-manifest.js";

/** What marks a test file (`globs`), and the old test files that a human allowed to change. */
interface TestRules {
  globs: string[];
  allowed: readonly string[];
}

/** One line for each old test file in the diff, and the paths of the changed ones (a human may allow those; a deleted or replaced file is never allowed). */
export interface OldTests {
  reasons: string[];
  changed: string[];
}

const KIND_WORD = { gone: "deleted", file: "changed", other: "changed" } as const;

export function oldTestChanges(dir: string, base: string, tests: TestRules, diff: string[]): OldTests {
  const found = diff
    .filter((p) => isTestFile(tests.globs, p) && existsOnRef(dir, base, p))
    .map((p) => ({ p, kind: kindOf(join(dir, p)) }))
    .filter((f) => !(tests.allowed.includes(f.p) && f.kind === "file"));
  return {
    reasons: found.map((f) => `${KIND_WORD[f.kind]} old test file ${named(f.p)}`),
    changed: found.filter((f) => f.kind === "file").map((f) => f.p),
  };
}
