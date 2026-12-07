/**
 * Q1: the test files a task or a run added or changed, the `commands.testFile` command for them, and the tree hash
 * a green gate:measure records. They let a driver run start fewer tests: the new tests run first, and a base that
 * gate:measure already found green is not tested again.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { dashSafe, failingCut, shellQuote } from "../checks.js";
import { git, taskDiffPaths } from "../git.js";
import { listRuns, readRun } from "../store.js";
import type { RunFile } from "../types.js";
import { isTestFile } from "./frozen.js";

/** Files under `testGlobs` that changed since `base` (tracked or untracked) and still exist as files. */
export function changedTestFiles(dir: string, base: string | null, testGlobs: string[]): string[] {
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

/** `commands.testFile` followed by the quoted files; "" when there is no testFile command or no file. */
export function testFileCommand(testFile: string | undefined, files: string[]): string {
  const prefix = testFile?.trim() ?? "";
  if (prefix === "" || files.length === 0) return "";
  return `${prefix} ${files.map((f) => shellQuote(dashSafe(f))).join(" ")}`;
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

/** Q1: the code files `commands.related` is given; a document or a config file has no related test. */
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|py|go|rs|rb|java|kt|swift|php|cs|sh)$/;

/** Q1: a config file (`vitest.config.ts`): a test runner reruns every test when it changes, so it is not related. */
const CONFIG_FILE = /(?:^|\/)[^/]+\.config\.[^/.]+$/;

/**
 * Q1: `commands.related` with `{files}` replaced by the quoted source files among `changed` (a test file is left
 * out); "" when there is no related command or no source file.
 */
export function relatedCommand(related: string | undefined, changed: string[], testGlobs: string[]): string {
  const cmd = related?.trim() ?? "";
  const files = changed.filter((p) => SOURCE_FILE.test(p) && !CONFIG_FILE.test(p) && !isTestFile(testGlobs, p));
  if (cmd === "" || files.length === 0) return "";
  return cmd.split("{files}").join(files.map((f) => shellQuote(dashSafe(f))).join(" "));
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

/** Q1: true when this run already saw `cmd` exit 0 on the clean tree `tree`. */
export function ranGreen(run: RunFile, tree: string | null, cmd: string): boolean {
  return tree !== null && (run.greenRuns ?? []).some((g) => g.tree === tree && g.cmd === cmd);
}

/**
 * Q1: the tree hash of the files as they are now (tracked and untracked, ignored files and `.claude/tmp/` left out),
 * or null when git cannot say. A copy of the index is used, so the real index does not change.
 */
export function workTree(dir: string): string | null {
  const tmp = mkdtempSync(join(tmpdir(), "agent-stack-tree-"));
  try {
    const index = join(tmp, "index");
    // LC_ALL=C: the refusal below is matched by its English text.
    const env = { ...process.env, GIT_INDEX_FILE: index, LC_ALL: "C" };
    const run = (args: string[]) => spawnSync("git", args, { cwd: dir, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const real = git(dir, ["rev-parse", "--git-path", "index"]).stdout.trim();
    if (real !== "" && existsSync(resolve(dir, real))) copyFileSync(resolve(dir, real), index);
    else if (run(["read-tree", "HEAD"]).status !== 0) return null;
    const added = run(["add", "-A", "--", ".", ":(exclude).claude/tmp"]);
    // F1: when `.gitignore` ignores `.claude/`, git refuses the exclude of `.claude/tmp` (exit 1), so the tree was
    // null and no check was ever marked green. `add -A` skips ignored paths by itself, so the plain `.` is enough.
    const ignored = added.status !== 0 && /ignored by one of your \.gitignore/.test(added.stderr ?? "");
    if (ignored ? run(["add", "-A", "--", "."]).status !== 0 : added.status !== 0) return null;
    const r = run(["write-tree"]);
    const t = (r.stdout ?? "").trim();
    return r.status === 0 && t !== "" ? t : null;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Q1: the tree and the test command the last finished run (other than `exceptId`) found green at gate:measure, or null. */
export function lastGreen(dir: string, exceptId: string): { tree: string; cmd: string } | null {
  for (const id of listRuns(dir).reverse()) {
    if (id === exceptId) continue;
    const run = readRun(dir, id);
    if (run === null || run.status !== "finished") continue;
    // A run file without the command (from before the command was saved) never skips base-check.
    return run.greenTree !== undefined && run.greenTestCmd !== undefined ? { tree: run.greenTree, cmd: run.greenTestCmd } : null;
  }
  return null;
}
