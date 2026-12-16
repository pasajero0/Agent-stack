/** What the program watches while a task runs: the files that hold its rules, the branch, HEAD, and a role that must not write. */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { currentBranch, git, headSha, mustGit } from "../../run/adapters/git/git.js";
import { lineWorkTree } from "./work-tree.js";

/**
 * The files that decide the steps, the allowed commands and the rules of the roles. Read from the disk, not from git:
 * `.agents/` and `.claude/` may be ignored by git. `.claude/tmp` is not here: the commands write to it.
 */
const RULE_PATHS = [
  ".agents/switchboard",
  ".agents/accepted",
  ".agents/skills",
  ".claude/gates.json",
  ".claude/settings.json",
  ".claude/bin",
  ".claude/hooks",
  ".claude/agents",
  ".claude/skills",
  ".claude/rules",
  ".claude/commands",
  "CLAUDE.md",
  "AGENTS.md",
  ".mcp.json",
];

/** The hooks folder and the config file of git, where git says they are (a worktree has them elsewhere). */
function gitRulePaths(dir: string): string[] {
  return ["hooks", "config"].flatMap((name) => {
    const r = git(dir, ["rev-parse", "--git-path", name]);
    return r.ok && r.stdout.trim() !== "" ? [r.stdout.trim()] : [];
  });
}

export interface Watched {
  /** Each rule file to the hash of its content. */
  files: Map<string, string>;
  branch: string | null;
  /** The last commit the program knows: the start, then each commit of the commit step. */
  lastCommit: string;
}

/** A link is followed: some skills are links to `.agents/skills`. */
function hashFiles(dir: string, rel: string, out: Map<string, string>): void {
  // `resolve` keeps a path that git gives as absolute.
  const path = resolve(dir, rel);
  if (!existsSync(path)) return;
  if (statSync(path).isDirectory()) for (const name of readdirSync(path)) hashFiles(dir, `${rel}/${name}`, out);
  else out.set(rel, createHash("sha256").update(readFileSync(path)).digest("hex"));
}

export function watch(dir: string): Watched {
  const files = new Map<string, string>();
  for (const rel of [...RULE_PATHS, ...gitRulePaths(dir)]) hashFiles(dir, rel, files);
  return { files, branch: currentBranch(dir), lastCommit: headSha(dir) };
}

/** What changed of the watched things since `was`, as one reason; null when nothing. If they cannot be read, that is a reason. */
export function watchedChange(dir: string, was: Watched): string | null {
  let now: Watched;
  try {
    now = watch(dir);
  } catch (e) {
    return `the files that hold the rules of the task cannot be read: ${e instanceof Error ? e.message : String(e)}`;
  }
  const changed = [...new Set([...was.files.keys(), ...now.files.keys()])].filter((f) => was.files.get(f) !== now.files.get(f));
  if (changed.length > 0) return `the task changed files that hold its own rules: ${changed.sort().join(", ")}`;
  if (now.branch !== was.branch) return `the branch changed from ${was.branch ?? "none"} to ${now.branch ?? "none (detached HEAD)"}`;
  if (now.lastCommit !== was.lastCommit) return `HEAD moved from ${was.lastCommit} to ${now.lastCommit}, and task-cycle did not commit`;
  return null;
}

/** The files of the work tree as one git tree; files that git ignores are not in it. */
export function treeNow(dir: string): string {
  const tree = lineWorkTree(dir);
  if (tree === null) throw new Error("git cannot read the state of the work tree");
  return tree;
}

/** The files that differ between the tree `before` and the work tree. */
export function changedSince(dir: string, before: string): string[] {
  return mustGit(dir, ["diff", "--name-only", "--no-renames", "-z", before, treeNow(dir)]).split("\0").filter((p) => p !== "");
}
