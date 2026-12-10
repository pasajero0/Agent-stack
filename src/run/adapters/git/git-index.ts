/** A temporary git index of the pipeline driver: one work-tree snapshot that leaves the real index untouched. */
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { git, type GitResult } from "./git.js";

/** Runs git in a fixed folder with a fixed environment (a temporary index). */
type IndexGit =(args: string[]) => GitResult;

/**
 * Runs `fn` with a temporary git index, seeded from a copy of the real index (`seed` "index"; HEAD when there is
 * none) or from HEAD. `fn` gets a git runner that uses the temporary index, with `LC_ALL=C` (git's refusals are
 * matched by their English text). The real index is untouched and the temporary folder is removed when `fn` returns
 * or throws. A failed seed throws an Error. `indexFile` names the index file instead of a new temporary folder.
 */
export function withTempIndex<T>(dir: string, seed: "index" | "HEAD", fn: (g: IndexGit) => T, indexFile?: string): T {
  const tmp = indexFile === undefined ? mkdtempSync(join(tmpdir(), "agent-stack-index-")) : null;
  const index = indexFile ?? join(tmp ?? "", "index");
  const env = { GIT_INDEX_FILE: index, LC_ALL: "C" };
  const g: IndexGit = (args) => git(dir, args, undefined, env);
  const cleanup = (): void => rmSync(tmp ?? index, { recursive: tmp !== null, force: true });
  try {
    if (indexFile !== undefined) rmSync(indexFile, { force: true });
    const real = seed === "index" ? git(dir, ["rev-parse", "--git-path", "index"]).stdout.trim() : "";
    if (real !== "" && existsSync(resolve(dir, real))) copyFileSync(resolve(dir, real), index);
    else {
      const read = g(["read-tree", "HEAD"]);
      if (!read.ok) throw new Error(`git read-tree failed: ${(read.stderr || read.stdout).trim()}`);
    }
    return fn(g);
  } finally {
    cleanup();
  }
}

/**
 * `git add -A -- <pathspec>` in the temporary index. When `.gitignore` ignores `.claude/`, git refuses the exclude of
 * `.claude/tmp` (exit 1); `add -A` skips ignored paths by itself, so the plain `.` is enough then.
 */
export function addTree(g: IndexGit, pathspec: string[]): GitResult {
  const added = g(["add", "-A", "--", ...pathspec]);
  if (!added.ok && /ignored by one of your \.gitignore/.test(added.stderr)) return g(["add", "-A", "--", "."]);
  return added;
}
