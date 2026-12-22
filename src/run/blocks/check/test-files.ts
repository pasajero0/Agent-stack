/**
 * Q1: the test files a task or a run added or changed, the `commands.testFile` command for them, and the record of
 * the commands that ran green on a tree. They let a driver run start fewer tests: the new tests run first, and a base
 * that an earlier run already saw green is not tested again.
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { dashSafe, failingCut, shellQuote } from "./checks.js";
import { git, taskDiffPaths } from "../../../adapters/git/git.js";
import { addTree, withTempIndex } from "../../../adapters/git/git-index.js";
import { listRuns, readRun } from "../../core/run-file/store.js";
import type { RunFile } from "../../core/types/types.js";
import { isTestFile } from "./frozen.js";

/** Files under `testGlobs` that changed since `base` (tracked or untracked) and still exist as files. */
function changedTestFiles(dir: string, base: string | null, testGlobs: string[]): string[] {
  if (base === null || testGlobs.length === 0) return [];
  return taskDiffPaths(dir, base).filter((p) => {
    if (!isTestFile(testGlobs, p)) return false;
    try {
      return statSync(join(dir, p)).isFile();
    } catch {
      return false;
    }
  });
}

/**
 * Defect 156: the files for the test file command. `testGlobs` holds name globs (the last segment is a name pattern,
 * such as `*.test.*` or `**` + `/*.test.ts`) and folder globs (the last segment is only `*` or `**`, such as
 * `tests/*`). A file whose base name matches the name pattern of a name glob is a test file; a file that matches only a
 * folder glob is a helper, which the related step and the full test command cover. With no name glob, every file is
 * kept (the old behaviour).
 */
function testFileTargets(files: string[], testGlobs: string[]): string[] {
  const names = testGlobs.map((g) => g.split("/").pop() ?? g).filter((last) => last !== "*" && last !== "**" && last !== "");
  if (names.length === 0) return files;
  return files.filter((p) => isTestFile(names, p.split("/").pop() ?? p));
}

/** The changed files that go into the test file command: the changed test files without the helpers. */
export function changedTestFileTargets(dir: string, base: string | null, testGlobs: string[]): string[] {
  return testFileTargets(changedTestFiles(dir, base, testGlobs), testGlobs);
}

/** `commands.testFile` followed by the quoted files; "" when there is no testFile command or no file. */
export function testFileCommand(testFile: string | undefined, files: string[]): string {
  const prefix = testFile?.trim() ?? "";
  if (prefix === "" || files.length === 0) return "";
  return `${prefix} ${files.map((f) => shellQuote(dashSafe(f))).join(" ")}`;
}

/**
 * Defect 149: the commands `build(files)` split so that each is at most `limit` characters (the allow list refuses a
 * longer one), every file in exactly one command, in order. One file whose own command is over the limit stays one
 * command. "" from `build` for all files (no command) gives no command.
 */
export function splitFileCommand(build: (files: string[]) => string, files: string[], limit = 3500): string[] {
  const whole = build(files);
  if (whole === "") return [];
  if (whole.length <= limit) return [whole];
  const out: string[] = [];
  let current: string[] = [];
  for (const f of files) {
    if (current.length > 0 && build([...current, f]).length > limit) {
      out.push(build(current));
      current = [];
    }
    current.push(f);
  }
  if (current.length > 0) out.push(build(current));
  return out;
}

/** The `commands.testFile` commands for `files`, split to the allow-list limit (defect 149). */
export function testFileCommands(testFile: string | undefined, files: string[]): string[] {
  return splitFileCommand((fs) => testFileCommand(testFile, fs), files);
}

/**
 * Q1: the files named in the failing lines of a red output (vitest `FAIL path > test` lines) that exist as files
 * inside the repository, in order, once each. A path outside the repository, one that does not exist and one that
 * matches no `testGlobs` is left out. When the failing lines were cut, nothing is returned: a file in the lost lines
 * would be missed, so the caller reruns the whole command.
 */
export function failingTestFiles(dir: string, failing: string | undefined, testGlobs: string[]): string[] {
  const found: string[] = [];
  if (failingCut(failing ?? "")) return found;
  for (const line of (failing ?? "").split("\n")) {
    for (const m of line.matchAll(/[\w@./-]+\.[A-Za-z]\w*/g)) {
      const p = m[0].replace(/^\.\//, "");
      if (p.startsWith("/") || p.split("/").includes("..") || found.includes(p) || !isTestFile(testGlobs, p)) continue;
      try {
        if (statSync(join(dir, p)).isFile()) found.push(p);
      } catch {
        // not a file in the repository
      }
    }
  }
  return found;
}

/** Q1: the files changed since `base` (tracked or untracked) that still exist as files. */
export function changedFiles(dir: string, base: string | null): string[] {
  if (base === null) return [];
  return taskDiffPaths(dir, base).filter((p) => {
    try {
      return statSync(join(dir, p)).isFile();
    } catch {
      return false;
    }
  });
}

/**
 * The files that differ between commit `from` and HEAD, deleted ones included, or null when git cannot say (`from`
 * is not a commit here). Uncommitted changes are not in it: the caller needs a clean tree.
 */
export function changedSince(dir: string, from: string): string[] | null {
  const r = git(dir, ["diff", "--name-only", "--no-renames", "-z", from, "HEAD"]);
  return r.ok ? r.stdout.split("\0").filter((p) => p !== "") : null;
}

/** The tree hash of HEAD, or null when git cannot say. */
export function headTree(dir: string): string | null {
  const r = git(dir, ["rev-parse", "--verify", "--quiet", "HEAD^{tree}"]);
  const t = r.stdout.trim();
  return r.ok && t !== "" ? t : null;
}

/** Q1: records that `cmd` exited 0 on the tree `tree` in this run; an empty command or tree is not recorded. */
export function noteGreen(run: RunFile, tree: string | null, cmd: string): void {
  if (tree === null || cmd.trim() === "" || ranGreen(run, tree, cmd)) return;
  run.greenRuns = [...(run.greenRuns ?? []), { tree, cmd }];
}

/**
 * True when running `other` also runs `cmd`: it is the same command, or `pnpm <script>` / `pnpm run <script>` whose
 * package.json script, split on ' && ', has `cmd` as one of its parts. A script with another shell operator (`;`, `|`,
 * a single `&`, a backtick, a new line), a missing package.json or a missing script gives no cover.
 */
export function coveredBy(projectDir: string, cmd: string, other: string): boolean {
  const want = cmd.trim();
  if (want === "") return false;
  if (want === other.trim()) return true;
  const m = /^pnpm (?:run )?([\w:.-]+)$/.exec(other.trim());
  if (m === null) return false;
  const script = packageScript(projectDir, m[1] ?? "");
  if (script === null) return false;
  const parts = script.split(" && ").map((p) => p.trim());
  if (parts.some((p) => p === "" || /[;|&`\n]/.test(p))) return false;
  return parts.includes(want);
}

/** The script `name` of the package.json in `projectDir`, or null when the file, its JSON or the script is missing. */
function packageScript(projectDir: string, name: string): string | null {
  try {
    const pkg: unknown = JSON.parse(readFileSync(join(projectDir, "package.json"), "utf8"));
    const scripts = typeof pkg === "object" && pkg !== null ? (pkg as { scripts?: unknown }).scripts : undefined;
    const script = typeof scripts === "object" && scripts !== null ? (scripts as Record<string, unknown>)[name] : undefined;
    return typeof script === "string" ? script : null;
  } catch {
    return null;
  }
}

/**
 * Q1: true when this run already saw `cmd` exit 0 on the clean tree `tree`. With `projectDir`, a green of a command
 * that covers `cmd` (see coveredBy) counts as a green of `cmd`.
 */
export function ranGreen(run: RunFile, tree: string | null, cmd: string, projectDir?: string): boolean {
  return (
    tree !== null &&
    (run.greenRuns ?? []).some((g) => g.tree === tree && (g.cmd === cmd || (projectDir !== undefined && coveredBy(projectDir, cmd, g.cmd))))
  );
}

/**
 * Q1: the tree hash of the files as they are now (tracked and untracked, ignored files and `.claude/tmp/` left out),
 * or null when git cannot say. A copy of the index is used, so the real index does not change.
 */
export function workTree(dir: string): string | null {
  try {
    return withTempIndex(dir, "index", (g) => {
      if (!addTree(g, [".", ":(exclude).claude/tmp"]).ok) return null;
      const r = g(["write-tree"]);
      const t = r.stdout.trim();
      return r.ok && t !== "" ? t : null;
    });
  } catch {
    // the seed failed: git cannot say
    return null;
  }
}

/** Q1: how many of the most recent run folders `earlierGreenRun` reads. */
const GREEN_LOOKBACK = 20;

/**
 * Q1: the id of the newest run (other than `exceptId`, among the GREEN_LOOKBACK most recent) whose `greenRuns` says
 * `cmd` exited 0 on the tree `tree`, or null. The status of that run does not matter. Quality floor: a green is reused
 * for the identical tree, or for a tree that differs only in GENERATED_DATA files (docs/metrics/*.csv), and for the
 * same command; so nothing that could change the result is skipped. The tree id does not cover files git ignores or
 * the machine.
 */
export function earlierGreenRun(
  dir: string,
  exceptId: string,
  tree: string | null,
  cmd: string,
  reason?: { generatedOnly?: boolean }
): string | null {
  const found = earlierGreen(dir, exceptId, tree, cmd);
  if (reason !== undefined && found !== null) reason.generatedOnly = found.generatedOnly;
  return found?.id ?? null;
}

/**
 * Files the driver writes from run files and commits itself. Tests read metrics tables only from temp folders
 * (scripts/arch/tests.mjs counts a test that reads the repo's own table), so a change here cannot change a test result.
 */
const GENERATED_DATA = ["docs/metrics/*.csv"];

/** True when `path` matches one pattern of `GENERATED_DATA` (`*` stands for one folder-free name part). */
function isGeneratedData(path: string): boolean {
  return GENERATED_DATA.some((g) => new RegExp(`^${g.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`).test(path));
}

/**
 * Like `earlierGreenRun`, with the reason. `generatedOnly` is true when no green is on this exact tree, so the newest
 * green of the command in the recent runs is taken, and every file that differs between its tree and `tree` is
 * generated data (GENERATED_DATA).
 */
function earlierGreen(
  dir: string,
  exceptId: string,
  tree: string | null,
  cmd: string
): { id: string; generatedOnly: boolean } | null {
  if (tree === null || cmd.trim() === "") return null;
  const recent = listRuns(dir).filter((id) => id !== exceptId).slice(-GREEN_LOOKBACK).reverse();
  const runs = recent.map((id) => ({ id, run: readRun(dir, id) }));
  const exact = runs.find((r) => r.run !== null && ranGreen(r.run, tree, cmd, dir));
  if (exact !== undefined) return { id: exact.id, generatedOnly: false };
  for (const { id, run } of runs) {
    const greenTree = newestGreenTree(dir, run, cmd);
    if (greenTree === null) continue;
    return onlyGeneratedDiffer(dir, greenTree, tree) ? { id, generatedOnly: true } : null;
  }
  return null;
}

/** The tree of the newest green of `cmd` (or of a command that covers it) in `run`: the last noted; null when none. */
function newestGreenTree(dir: string, run: ReturnType<typeof readRun>, cmd: string): string | null {
  const green = (run?.greenRuns ?? []).filter((g) => g.cmd === cmd || coveredBy(dir, cmd, g.cmd));
  return green[green.length - 1]?.tree ?? null;
}

/** True when at least one file differs between the trees `from` and `to`, and every differing file is GENERATED_DATA. */
function onlyGeneratedDiffer(dir: string, from: string, to: string): boolean {
  const d = git(dir, ["diff", "--name-only", "--no-renames", "-z", from, to]);
  if (!d.ok) return false;
  const files = d.stdout.split("\0").filter((p) => p !== "");
  return files.length > 0 && files.every(isGeneratedData);
}
