/** What the program watches while a task runs: the files that hold its rules, the branch, HEAD, and a role that must not write. */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { currentBranch, git, headSha, mustGit } from "../run/adapters/git/git.js";
import { workPaths } from "./task-paths.js";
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

/** The hooks folder, the config file and three files of `info` (a role could hide its files there; the folder itself is not watched: `git gc` writes `info/refs`) of git, where git says they are (a worktree has them elsewhere). */
function gitRulePaths(dir: string): string[] {
  return ["hooks", "config", "info/exclude", "info/attributes", "info/sparse-checkout"].flatMap((name) => {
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

const LOCAL_SETTINGS = ".claude/settings.local.json";

/**
 * The keys of the personal settings that cannot open anything: they are not watched. Every other key counts, also a key that a later
 * version of Claude Code adds (permissions, hooks, env, sandbox, a command such as statusLine or apiKeyHelper, a list of MCP servers).
 */
const HARMLESS_KEYS = ["$schema", "model", "theme", "outputStyle"];

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

/**
 * One entry for each watched key of `.claude/settings.local.json`, named `<file> (<key>)`, so that a stop names the file and the key.
 * Not the bytes of the file: Claude Code writes it when a human approves a permission, and the other keys may change. A file that
 * cannot be read as a JSON object is one entry of its bytes.
 */
function hashLocalSettings(dir: string, out: Map<string, string>): void {
  const path = resolve(dir, LOCAL_SETTINGS);
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    out.set(`${LOCAL_SETTINGS} (not a JSON object)`, sha(text));
    return;
  }
  const keys = data as Record<string, unknown>;
  for (const [key, value] of Object.entries(keys)) if (!HARMLESS_KEYS.includes(key)) out.set(`${LOCAL_SETTINGS} (${key})`, sha(JSON.stringify(value)));
}

export function watch(dir: string): Watched {
  const files = new Map<string, string>();
  for (const rel of [...RULE_PATHS, ...gitRulePaths(dir)]) hashFiles(dir, rel, files);
  hashLocalSettings(dir, files);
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
  if (changed.length > 0) return `files that hold the rules of the task changed during the run, by the task or by you: ${changed.sort().join(", ")}; if it was you (you accepted another run, or clicked "always allow" in a chat), run agent-stack resume and type yes`;
  if (now.branch !== was.branch) return `the branch changed from ${was.branch ?? "none"} to ${now.branch ?? "none (detached HEAD)"}`;
  if (now.lastCommit !== was.lastCommit) return `HEAD moved from ${was.lastCommit} to ${now.lastCommit}, and the runner did not commit`;
  return null;
}

/** The files of the work tree as one git tree; files that git ignores are not in it. */
export function treeNow(dir: string): string {
  const tree = lineWorkTree(dir);
  if (tree === null) throw new Error("git cannot read the state of the work tree");
  return tree;
}

/** The files of work that differ between the tree `before` and the work tree. A mark is a rule file (watched above), not work. */
export function changedSince(dir: string, before: string): string[] {
  return workPaths(mustGit(dir, ["diff", "--name-only", "--no-renames", "-z", before, treeNow(dir)]).split("\0").filter((p) => p !== ""));
}
