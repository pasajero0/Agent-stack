/** Git helpers of the pipeline driver. Spec: docs/specs/v04/SPEC.md (Terms, Commits). */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { RunError } from "./errors.js";

const TMP_DIR = ".claude/tmp";
const TMP_EXCLUDE = `:(exclude)${TMP_DIR}`;

export interface GitResult {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
}

export interface CommitResult {
  ok: boolean;
  /** stdout and stderr of `git commit`, hook output included. */
  output: string;
  sha: string | null;
}

/** Runs `git <args>` in `dir`. Never throws on a non-zero exit. `env` is added to the process environment. */
export function git(dir: string, args: string[], input?: string, env?: Record<string, string>): GitResult {
  const r = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...(input !== undefined ? { input } : {}),
    ...(env !== undefined ? { env: { ...process.env, ...env } } : {}),
  });
  const code = r.status ?? 1;
  return { ok: code === 0, code, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function mustGit(dir: string, args: string[]): string {
  const r = git(dir, args);
  if (!r.ok) {
    throw new RunError(`git ${args.join(" ")} failed: ${(r.stderr || r.stdout).trim()}`, 1);
  }
  return r.stdout;
}

/** A path as a literal git pathspec, so `[`, `*` and `?` are not globs. */
function lit(path: string): string {
  return `:(literal)${path}`;
}

function isTmp(path: string): boolean {
  return path === TMP_DIR || path.startsWith(`${TMP_DIR}/`);
}

function splitZ(out: string): string[] {
  return out.split("\0").filter((p) => p !== "");
}

/** Paths from `git status --porcelain`, `.claude/tmp/` excluded. */
export function dirtyPaths(dir: string): string[] {
  const out = mustGit(dir, ["status", "--porcelain", "-z", "--untracked-files=all"]);
  const parts = out.split("\0");
  const paths: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i] ?? "";
    if (entry.length < 4) continue;
    const status = entry.slice(0, 2);
    paths.push(entry.slice(3));
    // A rename or copy is followed by its source path.
    if (status.includes("R") || status.includes("C")) i++;
  }
  return paths.filter((p) => !isTmp(p));
}

export function isClean(dir: string): boolean {
  return dirtyPaths(dir).length === 0;
}

/** Current branch, or null when HEAD is detached. */
export function currentBranch(dir: string): string | null {
  const r = git(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  return r.ok ? r.stdout.trim() : null;
}

export function headSha(dir: string): string {
  return mustGit(dir, ["rev-parse", "HEAD"]).trim();
}

export function branchExists(dir: string, name: string): boolean {
  return git(dir, ["show-ref", "--verify", "--quiet", `refs/heads/${name}`]).ok;
}

export function createBranch(dir: string, name: string, from: string): void {
  mustGit(dir, ["checkout", "-q", "-b", name, from]);
}

export function checkout(dir: string, name: string): void {
  mustGit(dir, ["checkout", "-q", name]);
}

/** `origin/<baseBranch>` when it exists, else `<baseBranch>`. */
export function baseRef(dir: string, baseBranch: string): string {
  const remote = `origin/${baseBranch}`;
  return git(dir, ["rev-parse", "--verify", "--quiet", `${remote}^{commit}`]).ok ? remote : baseBranch;
}

export function existsOnRef(dir: string, ref: string, path: string): boolean {
  return git(dir, ["cat-file", "-e", `${ref}:${path}`]).ok;
}

function untrackedPaths(dir: string): string[] {
  const out = mustGit(dir, ["ls-files", "--others", "--exclude-standard", "-z"]);
  return splitZ(out).filter((p) => !isTmp(p));
}

/** Paths changed since `base` (tracked and untracked), sorted, `.claude/tmp/` excluded. */
export function taskDiffPaths(dir: string, base: string): string[] {
  const tracked = splitZ(
    mustGit(dir, ["diff", "--name-only", "--no-renames", "-z", base, "--", ".", TMP_EXCLUDE])
  );
  return [...new Set([...tracked, ...untrackedPaths(dir)])].sort();
}

function countLines(path: string): number {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return 0;
  }
  if (text === "") return 0;
  const newlines = text.split("\n").length - 1;
  return text.endsWith("\n") ? newlines : newlines + 1;
}

/** Added plus deleted lines of `git … --numstat` output (LF or CRLF). Binary files show "-" and count as 0. */
export function numstatLines(out: string): number {
  let total = 0;
  for (const line of out.split(/\r?\n/)) {
    const [added, deleted] = line.split("\t");
    total += (Number(added) || 0) + (Number(deleted) || 0);
  }
  return total;
}

/** Added plus deleted lines since `base`, plus all lines of each untracked file. */
export function diffLines(dir: string, base: string): number {
  let total = numstatLines(mustGit(dir, ["diff", "--numstat", "--no-renames", base, "--", ".", TMP_EXCLUDE]));
  for (const p of untrackedPaths(dir)) total += countLines(join(dir, p));
  return total;
}

/** Human-readable stat of the task diff; untracked files are listed with their line counts. */
export function diffStat(dir: string, base: string): string {
  const stat = mustGit(dir, ["diff", "--stat", "--no-renames", base, "--", ".", TMP_EXCLUDE]).trimEnd();
  const fresh = untrackedPaths(dir).map((p) => ` ${p} (new, ${countLines(join(dir, p))} lines)`);
  return [stat, ...fresh].filter((s) => s !== "").join("\n");
}

function failed(r: GitResult): CommitResult {
  return { ok: false, output: `${r.stdout}${r.stderr}`, sha: null };
}

/**
 * Stages `wanted` with `git add -A` in the index that `env` names (the default index when `env` is empty).
 * `git add` refuses a path that is neither on disk nor in that index (a deletion staged already), so such a path
 * is left out. Gives the first failed git result, or null.
 */
function stage(dir: string, wanted: string[], env?: Record<string, string>): GitResult | null {
  const listed = git(dir, ["ls-files", "-z"], undefined, env);
  if (!listed.ok) return listed;
  const known = new Set(splitZ(listed.stdout));
  const addable = wanted.filter((p) => known.has(p) || existsSync(join(dir, p)));
  if (addable.length === 0) return null;
  const add = git(dir, ["add", "-A", "--", ...addable.map(lit)], undefined, env);
  return add.ok ? null : add;
}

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

/**
 * Commits HEAD plus `wanted` through a temporary index (`GIT_INDEX_FILE`), so the real index keeps every other
 * staged path and its staged content.
 */
function commitThroughTempIndex(dir: string, wanted: string[], message: string[]): GitResult {
  const tmp = mkdtempSync(join(tmpdir(), "agent-stack-index-"));
  const env = { GIT_INDEX_FILE: join(tmp, "index") };
  try {
    const read = git(dir, ["read-tree", "HEAD"], undefined, env);
    if (!read.ok) return read;
    const add = stage(dir, wanted, env);
    if (add) return add;
    return git(dir, ["commit", "-q", ...message], undefined, env);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Stages exactly `paths` (never `.claude/tmp/`) and commits only them. A refusal (hook, nothing to
 * commit) or any failed git step gives `ok: false` with the git output. A `body` becomes the message body.
 * A deletion that is already staged is no pathspec `git commit --only` accepts (`did not match any files`): then
 * the commit goes through a temporary index built from HEAD, and other staged paths stay staged.
 */
export function commitPaths(dir: string, paths: string[], header: string, body?: string): CommitResult {
  const wanted = [...new Set(paths)].filter((p) => !isTmp(p));
  if (wanted.length === 0) return { ok: false, output: "no paths to commit", sha: null };
  const add = stage(dir, wanted);
  if (add) return failed(add);
  const message = body === undefined ? ["-m", header] : ["-m", header, "-m", body];
  const gone = git(dir, ["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=D", "-z"]);
  if (!gone.ok) return failed(gone);
  const stagedDeletion = splitZ(gone.stdout).some((p) => wanted.includes(p));
  const commit = stagedDeletion
    ? commitThroughTempIndex(dir, wanted, message)
    : git(dir, ["commit", "-q", ...message, "--only", "--", ...wanted.map(lit)]);
  if (!commit.ok) return failed(commit);
  const head = git(dir, ["rev-parse", "HEAD"]);
  return head.ok ? { ok: true, output: `${commit.stdout}${commit.stderr}`, sha: head.stdout.trim() } : failed(head);
}

/** Moves HEAD to `sha`, keeping the index and the working tree. */
export function softReset(dir: string, sha: string): void {
  mustGit(dir, ["reset", "--soft", sha]);
}

/** Restores each path to its state on `base`; a path that is not on `base` is removed. */
export function restorePaths(dir: string, base: string, paths: string[]): void {
  for (const p of paths) {
    if (isTmp(p)) continue;
    if (existsOnRef(dir, base, p)) {
      mustGit(dir, ["checkout", "-q", base, "--", lit(p)]);
    } else {
      git(dir, ["rm", "-q", "-f", "--cached", "--ignore-unmatch", "--", lit(p)]);
      rmSync(join(dir, p), { force: true });
    }
  }
}

/** Header that `@commitlint/config-conventional` accepts: lowercase scope and subject start, no period, ≤ 100. */
/** A conventional `<type>(<scope>): ` or `<type>: ` at the start of a subject. */
const TYPE_PREFIX = /^(feat|fix|refactor|test|docs|chore|perf|style|build|ci|revert)(\([^)]*\))?!?:\s*/i;

/** Removes the stage or a type header the model repeated at the start of the subject (`A2: …`, `feat(a2): …`). */
function dropRepeatedPrefix(text: string, scope: string | null): string {
  // The stage, alone or with a task id (`A2: …`, `A3 T2: …`); a task id is letters, an optional dash, then digits
  // (T2, task-1, fix-1; F1 and Q1 of old runs).
  const stage = scope ? new RegExp(`^${scope.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s+[A-Za-z]+-?[0-9]+)?:\\s*`, "i") : null;
  let out = text;
  for (;;) {
    const next = out.replace(TYPE_PREFIX, "").replace(stage ?? /$^/, "");
    if (next === out || next.trim() === "") return out;
    out = next;
  }
}

export function normaliseHeader(type: string, scope: string | null, subject: string): string {
  if (subject.trim() === "") throw new RunError("commit subject is empty", 1);
  const prefix = scope ? `${type}(${scope.toLowerCase()}): ` : `${type}: `;
  let text = dropRepeatedPrefix(subject.trim().replace(/\s+/g, " "), scope);
  text = text.charAt(0).toLowerCase() + text.slice(1);
  text = text.slice(0, Math.max(0, 100 - prefix.length)).replace(/[.\s]+$/, "");
  return `${prefix}${text}`;
}

/**
 * `[a-z0-9-]`, at most 40 characters, no leading or trailing dash; `run` when nothing is left.
 * A longer text is cut at the last whole word that fits (a single word over 40 is cut hard).
 */
export function slugify(text: string): string {
  const full = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .replace(/-+$/, "");
  let slug = full;
  if (full.length > 40) {
    const lastDash = full.lastIndexOf("-", 40);
    slug = lastDash > 0 ? full.slice(0, lastDash) : full.slice(0, 40);
  }
  return slug === "" ? "run" : slug;
}
