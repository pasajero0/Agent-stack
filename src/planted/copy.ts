/** The temp copy of the real repository where the measure plants, checks and calls. Nothing here writes into the real tree. */
import { git, mustGit } from "../adapters/git/git.js";
import { makeCopy as makeTempCopy, removeCopy, type Copy } from "../adapters/git/temp-copy.js";

export { removeCopy, type Copy };

/** A clone of `realDir` at its `HEAD`, with the folders that git does not hold: `.claude/` and `.agents/switchboard/`. Never `git worktree`. */
export function makeCopy(realDir: string): Copy {
  return makeTempCopy(realDir, "agent-stack-planted-");
}

/** Back to `ref`: tracked files reset, new files removed. Ignored files stay (`node_modules`, the copied `.claude/`). */
export function restore(copy: Copy, ref: string): void {
  mustGit(copy.repo, ["reset", "--hard", ref]);
  mustGit(copy.repo, ["clean", "-fd"]);
}

/** Checks out `ref` in the copy, detached. Returns false when git refuses. */
export function checkoutDetached(copy: Copy, ref: string): boolean {
  return git(copy.repo, ["checkout", "--detach", ref]).ok;
}
