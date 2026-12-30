/** A temp copy of the real repository: a clone at `HEAD` plus the folders that git does not hold. Nothing here writes into the real tree. */
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { git, mustGit } from "./git.js";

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

/** Copies `.claude/` (without `tmp` and `settings.local.json`) and `.agents/switchboard/` of `realDir` into `repo`. */
function copyHarness(realDir: string, repo: string): void {
  const claude = join(realDir, ".claude");
  if (existsSync(claude)) {
    // A link stays a link: a resolved one would point back into the real tree.
    cpSync(claude, join(repo, ".claude"), {
      recursive: true,
      verbatimSymlinks: true,
      filter: (src) => !LEFT_OUT.includes(relative(claude, src).split(sep).join("/")),
    });
  }
  const board = join(realDir, ".agents", "switchboard");
  if (existsSync(board)) {
    mkdirSync(join(repo, ".agents"), { recursive: true });
    cpSync(board, join(repo, ".agents", "switchboard"), { recursive: true, verbatimSymlinks: true });
  }
}

/** A new temp folder that starts with `prefix`; `fill` makes the repo in it, then `calls/` and the harness are added. The folder goes if anything throws. */
function build(realDir: string, prefix: string, fill: (copy: Copy) => void): Copy {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const copy: Copy = { dir, repo: join(dir, "repo"), calls: join(dir, "calls"), head: "" };
  try {
    fill(copy);
    mkdirSync(copy.calls, { recursive: true });
    copyHarness(realDir, copy.repo);
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return copy;
}

/** A clone of `realDir` at its `HEAD`, in a temp folder that starts with `prefix`, with the folders that git does not hold. Never `git worktree`. */
export function makeCopy(realDir: string, prefix: string): Copy {
  const head = mustGit(realDir, ["rev-parse", "HEAD"]).trim();
  return build(realDir, prefix, (copy) => {
    mustGit(copy.dir, ["clone", "--no-checkout", realDir, "repo"]);
    mustGit(copy.repo, ["checkout", "--detach", head]);
    copy.head = head;
  });
}

/**
 * A copy of the tree of `commit` as a new git repository with one commit and no history: no clone, no remote, no alternates, so
 * nothing newer than `commit` can be read from it. The tree is written with a private index inside the copy folder. Never `git worktree`.
 */
export function makeBaseCopy(realDir: string, commit: string, prefix: string): Copy {
  return build(realDir, prefix, (copy) => {
    mkdirSync(copy.repo);
    mustGit(copy.repo, ["init", "-q"]);
    const env = { GIT_INDEX_FILE: join(copy.dir, "index") };
    const read = git(realDir, ["read-tree", commit], undefined, env);
    const out = read.ok ? git(realDir, ["checkout-index", "-a", `--prefix=${copy.repo}/`], undefined, env) : read;
    if (!out.ok) throw new Error(`the base copy of ${commit} failed: ${(out.stderr || out.stdout).trim()}`);
    mustGit(copy.repo, ["add", "-A"]);
    mustGit(copy.repo, ["-c", "user.name=agent-stack", "-c", "user.email=agent-stack@localhost", "-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "--allow-empty", "-m", "base"]);
    copy.head = mustGit(copy.repo, ["rev-parse", "HEAD"]).trim();
  });
}

/** Removes the whole copy. */
export function removeCopy(copy: Copy): void {
  rmSync(copy.dir, { recursive: true, force: true });
}
