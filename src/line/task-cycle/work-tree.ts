/**
 * The tree of the work tree for the line. As `workTree` of the old driver, with one more step: the temporary copy of the index
 * gets the mtime of the real index, rounded down to the whole second. A copy has a new mtime; git then trusts the stat data of
 * its entries and misses a change of the same size in the same second as the last write of the index ("racily clean").
 */
import { existsSync, mkdtempSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { git } from "../../run/adapters/git/git.js";
import { addTree, withTempIndex } from "../../run/adapters/git/git-index.js";

/** The tree hash of the files as they are now (`.claude/tmp` left out), or null when git cannot say. */
export function lineWorkTree(dir: string): string | null {
  const folder = mkdtempSync(join(tmpdir(), "agent-stack-line-index-"));
  const indexFile = join(folder, "index");
  try {
    return withTempIndex(
      dir,
      "index",
      (g) => {
        // The index of this work tree: in a linked worktree `--git-dir` is its own folder.
        const gitDir = git(dir, ["rev-parse", "--git-dir"]).stdout.trim();
        const real = gitDir === "" ? "" : resolve(dir, gitDir, "index");
        if (real !== "" && existsSync(real) && existsSync(indexFile)) {
          const sec = Math.floor(statSync(real).mtimeMs / 1000);
          utimesSync(indexFile, sec, sec);
        }
        if (!addTree(g, [".", ":(exclude).claude/tmp"]).ok) return null;
        const r = g(["write-tree"]);
        const t = r.stdout.trim();
        return r.ok && t !== "" ? t : null;
      },
      indexFile,
    );
  } catch {
    // the seed failed: git cannot say
    return null;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
