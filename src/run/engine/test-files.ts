/**
 * Q1: the test files a task or a run added or changed, the `commands.testFile` command for them, and the tree hash
 * a green gate:measure records. They let a driver run start fewer tests: the new tests run first, and a base that
 * gate:measure already found green is not tested again.
 */
import { statSync } from "node:fs";
import { join } from "node:path";
import { dashSafe, shellQuote } from "../checks.js";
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

/** The tree hash of HEAD, or null when git cannot say. */
export function headTree(dir: string): string | null {
  const r = git(dir, ["rev-parse", "--verify", "--quiet", "HEAD^{tree}"]);
  const t = r.stdout.trim();
  return r.ok && t !== "" ? t : null;
}

/** Q1: records that `cmd` exited 0 on the clean tree `tree` in this run; an empty command or tree is not recorded. */
export function noteGreen(run: RunFile, tree: string | null, cmd: string): void {
  if (tree === null || cmd.trim() === "" || ranGreen(run, tree, cmd)) return;
  run.greenRuns = [...(run.greenRuns ?? []), { tree, cmd }];
}

/** Q1: true when this run already saw `cmd` exit 0 on the clean tree `tree`. */
export function ranGreen(run: RunFile, tree: string | null, cmd: string): boolean {
  return tree !== null && (run.greenRuns ?? []).some((g) => g.tree === tree && g.cmd === cmd);
}

/** The tree hash the last finished run (other than `exceptId`) found green at gate:measure, or null. */
export function lastGreenTree(dir: string, exceptId: string): string | null {
  for (const id of listRuns(dir).reverse()) {
    if (id === exceptId) continue;
    const run = readRun(dir, id);
    if (run === null || run.status !== "finished") continue;
    return run.greenTree ?? null;
  }
  return null;
}
