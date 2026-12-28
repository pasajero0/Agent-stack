/** The temp copy of the real repository where the measure plants, checks and calls. Nothing here writes into the real tree. */
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { git, mustGit } from "../adapters/git/git.js";

/** The copy: `dir` holds `repo/` (the clone) and `calls/` (the call records, beside the clone so `taskDiff` never sees them). */
export interface Copy {
  dir: string;
  repo: string;
  calls: string;
  /** The sha of `HEAD` of the real repository: the clean state of the copy. */
  head: string;
}

/** The parts of `.claude/` that stay in the real tree: the runs of the tools, and the settings of this machine. */
const LEFT_OUT = [`tmp`, `settings.local.json`];

/** A clone of `realDir` at its `HEAD`, with the folders that git does not hold: `.claude/` and `.agents/switchboard/`. Never `git worktree`. */
export function makeCopy(realDir: string): Copy {
  const head = mustGit(realDir, ["rev-parse", "HEAD"]).trim();
  const dir = mkdtempSync(join(tmpdir(), "agent-stack-planted-"));
  const copy: Copy = { dir, repo: join(dir, "repo"), calls: join(dir, "calls"), head };
  try {
    mustGit(dir, ["clone", "--no-checkout", realDir, "repo"]);
    mustGit(copy.repo, ["checkout", "--detach", head]);
    mkdirSync(copy.calls, { recursive: true });
    const claude = join(realDir, ".claude");
    if (existsSync(claude)) {
      // A link stays a link: a resolved one would point back into the real tree.
      cpSync(claude, join(copy.repo, ".claude"), {
        recursive: true,
        verbatimSymlinks: true,
        filter: (src) => !LEFT_OUT.includes(relative(claude, src).split(sep).join("/")),
      });
    }
    const board = join(realDir, ".agents", "switchboard");
    if (existsSync(board)) {
      mkdirSync(join(copy.repo, ".agents"), { recursive: true });
      cpSync(board, join(copy.repo, ".agents", "switchboard"), { recursive: true, verbatimSymlinks: true });
    }
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return copy;
}

/** Back to `ref`: tracked files reset, new files removed. Ignored files stay (`node_modules`, the copied `.claude/`). */
export function restore(copy: Copy, ref: string): void {
  mustGit(copy.repo, ["reset", "--hard", ref]);
  mustGit(copy.repo, ["clean", "-fd"]);
}

/** Removes the whole copy. */
export function removeCopy(copy: Copy): void {
  rmSync(copy.dir, { recursive: true, force: true });
}

/** Checks out `ref` in the copy, detached. Returns false when git refuses. */
export function checkoutDetached(copy: Copy, ref: string): boolean {
  return git(copy.repo, ["checkout", "--detach", ref]).ok;
}
