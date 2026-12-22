/**
 * Frozen tests, check configs and package manifests: what a task may not weaken without the human. Spec:
 * docs/specs/v04/SPEC.md, Terms "Frozen tests", "Check config", "Package manifest"; AC-66. Deterministic
 * comparisons against the task's base, no model. The config part is in frozen-config.ts, the manifest part
 * in frozen-manifest.ts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { existsOnRef, git, taskDiffPaths } from "../../../adapters/git/git.js";
import type { ListedChange } from "../../core/rules/listed-changes.js";
import { SKIPS_REGEX } from "./skip-marks.js";
import { changedConfigs, isCheckConfig, isTestFile, isTestRunnerConfig, kindOf } from "./frozen-config.js";
import { isManifest, manifestChanges, named } from "./frozen-manifest.js";

export { isTestFile };

// `(?<![.\w])` keeps `re.test(` and `submit(` out of the test count.
const TESTS = /(?<![.\w])(?:it|test)(?:\.\w+)*\s*\(|\bdef\s+test_|\bfunc\s+Test|#\[test\]/g;
const ASSERTIONS = /\bexpect\s*\(|\b(?:debug_)?assert(?:_\w+|\.\w+|[A-Z]\w*)?!?\s*[\s(]|\bt\.(?:Errorf?|Fatalf?)\s*\(/g;
// The skip marks are one list, shared with cheat-guard (skip-marks.ts).
const SKIPS = SKIPS_REGEX;

const count = (text: string, re: RegExp): number => (text.match(re) ?? []).length;

/** What weakened one frozen test file: fewer tests or assertions, more skip marks. */
function weakened(path: string, before: string, now: string): string[] {
  const out: string[] = [];
  for (const [name, re] of [["tests", TESTS], ["assertions", ASSERTIONS]] as const) {
    const b = count(before, re);
    const n = count(now, re);
    if (n < b) out.push(`${path}: ${name} ${b} → ${n}`);
  }
  const b = count(before, SKIPS);
  const n = count(now, SKIPS);
  if (n > b) out.push(`${path}: skip marks ${b} → ${n}`);
  return out;
}

/**
 * The changes since `base` to frozen tests (files matching `testGlobs` at the base), to check configs that
 * exist at the base and to package manifests, each as one line (AC-66). Only files in the task diff can have
 * changed.
 */
export function testChanges(dir: string, base: string, testGlobs: string[]): string[] {
  const diff = taskDiffPaths(dir, base);
  // Filtered before `existsOnRef`, which is one git process per path.
  const paths = diff.filter((p) => (isTestFile(testGlobs, p) || isCheckConfig(p)) && existsOnRef(dir, base, p));
  const out: string[] = [];
  for (const p of paths) {
    if (!isTestFile(testGlobs, p)) continue;
    const kind = kindOf(join(dir, p));
    if (kind !== "file") {
      out.push(`${kind === "gone" ? "deleted" : "replaced"} test file ${named(p)}`);
      continue;
    }
    const before = git(dir, ["show", `${base}:${p}`]).stdout;
    const now = readFileSync(join(dir, p), "utf8");
    // A binary fixture is not counted.
    if (!before.includes("\0") && !now.includes("\0")) out.push(...weakened(named(p), before, now));
  }
  for (const { path: p, files } of changedConfigs(dir, base, testGlobs, paths)) {
    // A test runner config that only lists new test files cannot weaken a check that existed (defect 58).
    if (files !== null) continue;
    // Keyed by content: a later edit of an allowed config is a new change (AC-66).
    if (kindOf(join(dir, p)) === "gone") out.push(`deleted check config ${named(p)}`);
    else out.push(`changed check config ${named(p)} (now ${git(dir, ["hash-object", "--", p]).stdout.trim().slice(0, 7)})`);
  }
  for (const p of diff) if (isManifest(p)) out.push(...manifestChanges(dir, base, p));
  return out;
}

/**
 * The test runner configs whose change since `base` only lists new test files, one line per config for the
 * human: testChanges reports them as nothing (defect 58).
 */
export function passedConfigChanges(dir: string, base: string, testGlobs: string[]): string[] {
  const paths = taskDiffPaths(dir, base).filter((p) => isTestRunnerConfig(p) && existsOnRef(dir, base, p));
  return changedConfigs(dir, base, testGlobs, paths).flatMap(({ path, files }) =>
    files === null ? [] : [`test config change passed: ${named(path)} lists new test file(s) ${files.map(named).join(", ")}`],
  );
}

/**
 * Q1: splits the changes into those a listed change covers and the rest. A listed `test` is `file` or
 * `file:test name`; it covers a deleted or replaced test file, or fewer tests or assertions, in its whole file:
 * the counts are per file, so the review checks every test change in that file. Never covered: a skip or focus
 * mark, a check config, a manifest.
 */
export function splitListed(changes: string[], listed: ListedChange[]): { covered: string[]; rest: string[] } {
  // `named`, as on the change lines, so both sides compare the same text.
  const files = listed.map((l) => named(l.test.trim().split(":")[0] ?? "")).filter((f) => f !== "");
  const covers = (c: string): boolean => {
    const m = /^(?:(?:deleted|replaced) test file (.+)|(.+): (?:tests|assertions) \d+ → \d+)$/.exec(c);
    const file = m?.[1] ?? m?.[2];
    return file !== undefined && files.includes(file);
  };
  return { covered: changes.filter(covers), rest: changes.filter((c) => !covers(c)) };
}
