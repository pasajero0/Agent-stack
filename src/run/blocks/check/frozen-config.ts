/**
 * Check configs for the frozen-test check (frozen.ts): which files are check configs, and which changes to a test
 * runner config only list new test files. Spec: docs/specs/v04/SPEC.md, Term "Check config"; AC-66.
 */
import { lstatSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join, posix } from "node:path";
import { globMatch } from "./checks.js";
import { existsOnRef, git } from "../../../adapters/git/git.js";

/** Check configs; a pattern with `/` matches the whole path, any other the file name in any folder. */
const CHECK_CONFIGS: readonly string[] = [
  ".github/workflows/*",
  ".gitlab-ci.yml",
  "vitest.config.*",
  "vitest.workspace.*",
  "jest.config.*",
  "playwright.config.*",
  "eslint.config.*",
  ".eslintrc*",
  "biome.json",
  "biome.jsonc",
  "pytest.ini",
  "tox.ini",
  "ruff.toml",
  ".ruff.toml",
  ".golangci.*",
  "clippy.toml",
  "pnpm-workspace.yaml",
];

export const isTestFile = (globs: string[], p: string): boolean => globs.some((g) => globMatch(g, p));

/** The kind of what is at `path` now: gone, a regular file, or something else (a folder, a submodule). */
export function kindOf(path: string): "gone" | "file" | "other" {
  try {
    return lstatSync(path).isFile() ? "file" : "other";
  } catch {
    return "gone";
  }
}

export function isCheckConfig(path: string): boolean {
  return CHECK_CONFIGS.some((g) => globMatch(g, g.includes("/") ? path : basename(path)));
}

/**
 * Test runner configs, the only check configs whose change can pass as "adds new test files only". Not CI
 * workflows: a new step can run any command, one that removes tests too, so code cannot judge it.
 */
const TEST_RUNNER_CONFIGS: readonly string[] = ["vitest.config.*", "vitest.workspace.*", "jest.config.*", "playwright.config.*"];

export const isTestRunnerConfig = (path: string): boolean => TEST_RUNNER_CONFIGS.some((g) => globMatch(g, basename(path)));

/** One quoted string, no escapes; its text, or null. */
const QUOTED = /^(?:"([^"\\]*)"|'([^'\\]*)'|`([^`\\$]*)`)$/;
const GLOB_CHARS = /[*?[\]{}!]/;

/** The text of a list entry line: trimmed and without one trailing comma, exactly one quoted string. Else undefined. */
function entry(line: string): string | undefined {
  let t = line.trim();
  if (t.endsWith(",")) t = t.slice(0, -1).trimEnd();
  const m = QUOTED.exec(t);
  return m === null ? undefined : (m[1] ?? m[2] ?? m[3]);
}

/** Opening lines of a list that selects test files, the whole trimmed line; a list under any other key runs code. */
const OPENS_TEST_LIST = /^(?:include|exclude|testMatch|testIgnore|testPathIgnorePatterns): \[$/;
/** A top-level `const NAME = [`, the whole line. */
const OPENS_CONST_LIST = /^const ([A-Za-z_$][\w$]*) = \[$/;

const escaped = (s: string): string => s.replace(/[$]/g, "\\$&");

/**
 * Whether the line at `at` lands in a list that selects test files. Walk up one line at a time: every line passed
 * is a list entry (`entry`); the first other line is the opening line, and the whole trimmed line is
 * `include: [` (or exclude, testMatch, testIgnore, testPathIgnorePatterns), or a top-level `const NAME = [`
 * whose every other use is directly `include: NAME` or `exclude: NAME`. A comment, a blank line, a spread, a
 * nested bracket, any other opening line or the top of the file: false. Line-based on purpose: no parser for
 * every config language, so the list must be written one entry per line directly under its opening line.
 */
function selectsTests(lines: string[], at: number): boolean {
  let k = at - 1;
  while (k >= 0 && entry(lines[k] ?? "") !== undefined) k--;
  if (k < 0) return false;
  const line = lines[k] ?? "";
  const t = line.trim();
  if (OPENS_TEST_LIST.test(t)) return true;
  const m = line.startsWith("const") ? OPENS_CONST_LIST.exec(t) : null;
  if (m?.[1] === undefined) return false;
  const name = escaped(m[1]);
  const rest = lines.filter((_, j) => j !== k).join("\n");
  const uses = (rest.match(new RegExp(`(?<![\\w$])${name}(?![\\w$])`, "g")) ?? []).length;
  const asList = (rest.match(new RegExp(`(?<![\\w$])(?:include|exclude)\\s*:\\s*${name}(?=[ \\t]*(?:[,}]|$))`, "gm")) ?? []).length;
  return uses > 0 && uses === asList;
}

/**
 * The new test files a test runner config at `path` lists, when its change since `base` only adds them: no
 * base line removed, and every added line lands in a list that selects test files (selectsTests) and is one
 * list entry (`entry`): a quoted path with no glob character, of a test file that did not exist
 * at the base and is a regular file now. Null otherwise. Paths in a config are relative to its folder.
 */
function listsNewTests(dir: string, base: string, path: string, testGlobs: string[]): string[] | null {
  if (!isTestRunnerConfig(path) || kindOf(join(dir, path)) !== "file") return null;
  const before = git(dir, ["show", `${base}:${path}`]).stdout.split("\n");
  const now = readFileSync(join(dir, path), "utf8").split("\n");
  // No base line removed: the base lines are a subsequence of the lines now; the others are added.
  const added: number[] = [];
  let i = 0;
  for (const [at, line] of now.entries()) {
    if (i < before.length && line === before[i]) i++;
    else added.push(at);
  }
  if (i < before.length || added.length === 0) return null;
  const files: string[] = [];
  for (const at of added) {
    if (!selectsTests(now, at)) return null;
    const s = entry(now[at] ?? "");
    if (s === undefined || s === "" || GLOB_CHARS.test(s) || isAbsolute(s)) return null;
    const p = posix.normalize(posix.join(posix.dirname(path), s));
    if (p === ".." || p.startsWith("../")) return null;
    if (!isTestFile(testGlobs, p) || existsOnRef(dir, base, p) || kindOf(join(dir, p)) !== "file") return null;
    files.push(p);
  }
  return files;
}

/** The check configs at the base the task changed, with the new test files the ones that only add them list. */
export function changedConfigs(dir: string, base: string, testGlobs: string[], paths: string[]): { path: string; files: string[] | null }[] {
  return paths.filter(isCheckConfig).map((p) => ({ path: p, files: listsNewTests(dir, base, p, testGlobs) }));
}
