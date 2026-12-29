/** What the program watches while a task runs: the files that hold its rules, the branch, HEAD, and a role that must not write. */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { currentBranch, git, headSha, mustGit } from "../adapters/git/git.js";
import { watchedFiles } from "../switchboard/run-config.js";
import { shown } from "../utils/shown.js";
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

/** The hooks folder and three files of `info` (a role could hide its files there; the folder itself is not watched: `git gc` writes `info/refs`) of git, where git says they are (a worktree has them elsewhere). */
function gitRulePaths(dir: string): string[] {
  return ["hooks", "info/exclude", "info/attributes", "info/sparse-checkout"].flatMap((name) => {
    const r = git(dir, ["rev-parse", "--git-path", name]);
    return r.ok && r.stdout.trim() !== "" ? [r.stdout.trim()] : [];
  });
}

/** A config file of git (`config` or `config.worktree`), where git says it is. */
function gitConfigPath(dir: string, name: string): string | null {
  const r = git(dir, ["rev-parse", "--git-path", name]);
  return r.ok && r.stdout.trim() !== "" ? r.stdout.trim() : null;
}

/** The notes of editor extensions (GitLens, the GitHub extension, VS Code): git reads none of them. */
const EDITOR_NOTE = /^branch\..+\.(gk-[^.]*|vscode-merge-base|github-pr-owner-number)$/i;

/** The watched keys of `git config --null --list` (`key\nvalue\0`), each with all its values in order. */
function configValues(listing: string): Map<string, string[]> {
  const values = new Map<string, string[]>();
  for (const entry of listing.split("\0")) {
    if (entry === "") continue;
    const at = entry.indexOf("\n");
    const key = at < 0 ? entry : entry.slice(0, at);
    if (!EDITOR_NOTE.test(key)) values.set(key, [...(values.get(key) ?? []), at < 0 ? "\0none" : entry.slice(at + 1)]);
  }
  return values;
}

/** True for the two usual keys of upstream tracking; see `hashGitConfig`. */
function isTrackingKey(key: string, list: string[], values: Map<string, string[]>): boolean {
  if (!key.startsWith("branch.") || list.length !== 1) return false;
  const last = key.lastIndexOf(".");
  const name = key.slice("branch.".length, last);
  if (name === "") return false;
  const value = list[0] as string;
  const variable = key.slice(last + 1);
  if (variable === "merge") return value === `refs/heads/${name}`;
  if (variable === "remote") return values.get(`remote.${value}.url`) !== undefined;
  return false;
}

/**
 * One entry for each key of the git config file, named `<file> (<key>)`, so that a stop names the key. It compares the keys and their
 * values as git reads them, one entry per key, not the bytes of the file. The keys are read by git itself,
 * without the files that `include.path` names (the include line is a key and is watched). The notes of editor extensions are not
 * watched. A file that git cannot read is one entry of its bytes.
 *
 * Two usual keys are no entry, because a push with upstream tracking (`git push -u`, also from an editor) writes them and no rule
 * of the task changes: `branch.<name>.merge` with one value `refs/heads/<name>` (same name), and `branch.<name>.remote` with one value
 * that is a remote whose `remote.<value>.url` is set in the same file. Every other value stays an entry (another branch, a remote with
 * no url, a url or a path, two or more values), so a change from or to an unusual value stops the run. The name is the text between the
 * first dot and the last dot of the key: it may hold dots and slashes, and git keeps its case.
 */
function hashGitConfig(dir: string, out: Map<string, string>, name = "config"): void {
  const rel = gitConfigPath(dir, name);
  if (rel === null || !existsSync(resolve(dir, rel))) return;
  const r = git(dir, ["config", "--file", resolve(dir, rel), "--null", "--list"]);
  if (!r.ok) {
    out.set(rel, createHash("sha256").update(readFileSync(resolve(dir, rel))).digest("hex"));
    return;
  }
  const values = configValues(r.stdout);
  for (const [key, list] of values) {
    if (isTrackingKey(key, list, values)) continue;
    out.set(`${rel} (${key})`, sha(JSON.stringify(list)));
  }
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
  // watchedFiles: the files a project names in gates.json (a baseline of a ratchet check), hashed like a rule file.
  for (const rel of [...RULE_PATHS, ...gitRulePaths(dir), ...watchedFiles(dir)]) hashFiles(dir, rel, files);
  hashGitConfig(dir, files);
  hashGitConfig(dir, files, "config.worktree");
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
  if (changed.length > 0) return `files that hold the rules of the task changed during the run, by the task or by you: ${changed.sort().map(shown).join(", ")}; if it was you (you accepted another run, or clicked "always allow" in a chat), run agent-stack resume and type yes`;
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
