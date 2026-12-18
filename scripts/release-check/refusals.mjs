// The options of the release check and its refusals before the first paid command (AC-11 to AC-14, AC-23).
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { checkTasks, pickTasks } from "../eval/checks.mjs";
import { groupAlive } from "../eval/child.mjs";
import { git, LOCK, RESULT, ROOT } from "./files.mjs";

const DEFAULT_LIMIT_USD = 5;

/** AC-14: `--again` and `--limit-usd <n>`; the first bad option is refused alone. */
export function parseOptions(argv) {
  const opts = { again: false, limitUsd: DEFAULT_LIMIT_USD, problem: null };
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (word === "--again") {
      opts.again = true;
    } else if (word === "--limit-usd") {
      const value = argv[i + 1];
      const has = value !== undefined && !value.startsWith("--");
      if (has) i++;
      const n = has && /^[0-9]+(\.[0-9]+)?$/.test(value) ? Number(value) : NaN;
      if (!(n > 0)) return { ...opts, problem: `refused: --limit-usd needs a number above 0, got: ${has ? value : "nothing"}` };
      opts.limitUsd = n;
    } else {
      return { ...opts, problem: `refused: unknown option ${word}` };
    }
  }
  return opts;
}

/** AC-22: the refusal of a live lock. */
export const lockLine = (pid) =>
  `refused: another release check works (pid ${pid}); if that pid is not a release check (the system reused the number), ` +
  `delete the file ${LOCK} and call the command again`;

/** AC-23: the refusal when the result file names a paid child whose process group is alive; null otherwise. */
export function childLine(read) {
  const child = read.result?.child;
  if (child === null || typeof child !== "object" || !Number.isInteger(child.group) || child.group <= 0) return null;
  if (!groupAlive(child.group)) return null;
  return (
    `refused: a paid child of an earlier call still works (process group ${child.group}: ${child.command}); ` +
    `end it with kill -TERM -${child.group}, or, if that group is no such child, delete the file ${RESULT}`
  );
}

/** The same list as `MACHINE_VARIABLES` in src/guards/human.ts (a test compares the two). */
export const MACHINE_VARIABLES = ["CLAUDECODE", "AGENT_STACK_OWNER", "AGENT_STACK_RUN"];

/** The paths of `git status --porcelain -z`: a rename entry is followed by its source path. */
export function statusPaths(text) {
  const parts = text.split("\0");
  const paths = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === "") continue;
    paths.push(parts[i].slice(3));
    if (parts[i][0] === "R" || parts[i][0] === "C") i++;
  }
  return paths;
}

/**
 * The newest modification time of a file under src/ that git knows, and its path; none when there is no file. A file
 * that git does not know (.DS_Store, a file of an editor) is no source of the build.
 */
function newestSource() {
  let best = { ms: -1, path: null };
  const listed = git(["ls-files", "-z", "--", "src"]);
  if (listed.code !== 0) return best;
  for (const path of listed.stdout.split("\0")) {
    if (path === "") continue;
    let ms;
    try {
      ms = statSync(join(ROOT, path)).mtimeMs;
    } catch {
      // Deleted in the tree: git status refuses it.
      continue;
    }
    if (ms > best.ms) best = { ms, path };
  }
  return best;
}

/** AC-12: the build is missing or older than the commit, a file under src/ or package.json; null when it is fresh. */
function buildLine() {
  const head = git(["log", "-1", "--format=%ct %h"]);
  const [ct, short] = head.stdout.trim().split(" ");
  const candidates = [{ ms: Number(ct) * 1000, what: `the commit ${short}` }];
  const src = newestSource();
  if (src.path !== null) candidates.push({ ms: src.ms, what: src.path });
  try {
    candidates.push({ ms: statSync(join(ROOT, "package.json")).mtimeMs, what: "package.json" });
  } catch {
    // No package.json: nothing to compare.
  }
  let built = null;
  try {
    built = statSync(join(ROOT, "dist", "index.js")).mtimeMs;
  } catch {
    built = null;
  }
  // A missing build is older than all three: the line names the newest.
  const newer = candidates.filter((c) => Number.isFinite(c.ms) && (built === null || c.ms > built));
  if (built !== null && newer.length === 0) return null;
  const newest = newer.reduce((a, b) => (b.ms > a.ms ? b : a), newer[0] ?? { what: "the commit" });
  return `refused: the build is missing or older than ${newest.what}: run pnpm build`;
}

const isText = (v) => typeof v === "string" && v.trim() !== "";

/** The version in package.json: `{ version }`, or `{ why }` when the file is missing, not JSON or has no version. */
export function packageVersion() {
  let data;
  try {
    data = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  } catch (e) {
    return { why: e instanceof SyntaxError ? "not JSON" : (e?.code ?? String(e)) };
  }
  return isText(data?.version) ? { version: data.version } : { why: "no version" };
}

/** AC-14: the story sample has its two texts and its fixture. */
function sampleLines() {
  const lines = [];
  let sample = null;
  try {
    sample = JSON.parse(readFileSync(join(ROOT, "evals", "story", "sample.json"), "utf8"));
  } catch {
    sample = null;
  }
  for (const key of ["spec", "plan"]) {
    if (!isText(sample?.[key])) lines.push(`refused: evals/story/sample.json has no text ${key}`);
  }
  if (!existsSync(join(ROOT, "evals", "story", "fixture"))) lines.push("refused: evals/story/fixture/ is missing");
  return lines;
}

/** The eval tasks that the eval runner picks for `--runner`, and their problems. */
export function evalTasks() {
  const dir = join(ROOT, "evals", "tasks");
  const { picked, problems } = pickTasks(dir, []);
  return { picked, problems: problems.length > 0 ? problems : checkTasks(dir, picked, true) };
}

/** Every refusal of AC-11 to AC-14 after the options, one line each, in one list. */
export function otherRefusals(env = process.env) {
  const lines = [];
  for (const name of MACHINE_VARIABLES) {
    if (env[name]) lines.push(`refused: ${name} is set: this shell belongs to Claude Code or to a run; run the command in your own terminal`);
  }
  const status = git(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all"]);
  if (status.code !== 0) lines.push(`refused: git status failed: ${status.stderr.split("\n")[0].trim()}`);
  else {
    const paths = statusPaths(status.stdout);
    if (paths.length > 0) lines.push(`refused: the tree is not clean: ${paths.slice(0, 5).join(", ")}`);
  }
  const build = buildLine();
  if (build !== null) lines.push(build);
  const pkg = packageVersion();
  if (pkg.why !== undefined) lines.push(`refused: cannot read the version in package.json (${pkg.why})`);
  if (process.platform !== "darwin" && process.platform !== "linux") {
    lines.push(`refused: the platform ${process.platform} is not macOS or Linux`);
  }
  lines.push(...sampleLines());
  lines.push(...evalTasks().problems.map((p) => `refused: ${p}`));
  return lines;
}
