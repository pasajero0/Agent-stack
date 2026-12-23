/**
 * The old test files that a human allowed a task to change: `.agents/accepted/<run-id>.tests.json`, written only by
 * `agent-stack resume --allow-test`. It is not in the state of the run: the state is a file of the run folder, and a
 * permission of a human must come from a place that roles cannot write.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { git } from "../adapters/git/git.js";
import { isTestFile } from "./frozen-config.js";
import { isTexts } from "../shared/is-texts.js";
import { isRecord } from "../utils/is-record.js";
import { writeAtomic } from "../utils/write-atomic.js";
import { ACCEPTED_DIR } from "./acceptance-mark.js";
import { taskPaths } from "./task-paths.js";
import type { Run } from "../runner/types.js";

/** The path of the permission file of a run, from the root of the repository. */
const permitFile =(id: string): string => `${ACCEPTED_DIR}/${id}.tests.json`;

/** The files allowed for run `id`; a file that is not there allows nothing, and is no problem. A file that cannot be read says why. */
export function readAllowed(dir: string, id: string): { paths: string[]; operator?: true } | { why: string } {
  const file = join(dir, permitFile(id));
  if (!existsSync(file)) return { paths: [] };
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return { why: `the permission file ${permitFile(id)} cannot be read: ${e instanceof Error ? e.message : String(e)}; it allows nothing` };
  }
  if (!isRecord(data) || data.run !== id || !isTexts(data.paths) || typeof data.time !== "string") {
    return { why: `the permission file ${permitFile(id)} cannot be read: it is not the permission of run ${id}; it allows nothing` };
  }
  return data.operator === true ? { paths: data.paths, operator: true } : { paths: data.paths };
}

/** Adds the paths to the permission file of the run; `operator` marks the file as the operator's, and the mark stays. Throws when the file is there and cannot be read. */
export function addAllowed(dir: string, id: string, paths: string[], operator = false): void {
  const read = readAllowed(dir, id);
  if ("why" in read) throw new Error(read.why);
  const all = [...new Set([...read.paths, ...paths])];
  const mark = operator || read.operator === true ? { operator: true } : {};
  writeAtomic(join(dir, permitFile(id)), JSON.stringify({ version: 1, run: id, paths: all, ...mark, time: new Date().toISOString() }, null, 2) + "\n");
}

/** The git mode of `path` in `base` (100644, 100755, 120000 link, 040000 folder, 160000 submodule); null when there is no entry. */
function modeAt(dir: string, base: string, path: string): string | null {
  const r = git(dir, ["ls-tree", "-z", base, "--", path]);
  const entry = r.ok ? r.stdout.split("\0").find((e) => e.endsWith(`\t${path}`)) : undefined;
  return entry?.split(" ")[0] ?? null;
}

/** Why `path` cannot be allowed; null when it is a test file of this project, and an ordinary file at the base. */
export function notAllowable(dir: string, base: string, testGlobs: string[], path: string): string | null {
  const clean = posix.normalize(path);
  if (path.trim() === "" || posix.isAbsolute(path) || clean.startsWith("../") || clean === ".." || clean !== path) {
    return `--allow-test ${path}: give the path of the file from the root of the repository, with no "." or ".."`;
  }
  if (!isTestFile(testGlobs, path)) return `--allow-test ${path}: it is not a test file (run.testGlobs of .claude/gates.json)`;
  return modeProblem(modeAt(dir, base, path), path, base);
}

/** Why an entry of git with this mode is no ordinary file; null when it is one. */
function modeProblem(mode: string | null, path: string, base: string): string | null {
  if (mode === null) return `--allow-test ${path}: it is not an old test file; it does not exist at the start of the task (${base.slice(0, 7)})`;
  if (mode === "120000") return `--allow-test ${path}: it is a link at the start of the task; only an ordinary file may be allowed`;
  return mode === "100644" || mode === "100755" ? null : `--allow-test ${path}: it is a folder or a submodule at the start of the task; only an ordinary file may be allowed`;
}

const ALLOWED_START = "A human allowed this task to change these old test files: ";
const OPERATOR_START = "The operator, not a human, allowed this task to change these old test files: ";

/** The line that the roles read in the task text. */
export const allowedLine = (paths: string[], operator = false): string => `${operator ? OPERATOR_START : ALLOWED_START}${paths.join(", ")}`;

/** The task text without an earlier line of `allowedLine` (a human's or the operator's): a resume says the whole list again, once. */
export const withoutAllowedLine = (text: string): string =>
  text.split("\n\n").filter((paragraph) => !paragraph.startsWith(ALLOWED_START) && !paragraph.startsWith(OPERATOR_START)).join("\n\n");

/** The warning of a done run: the allowed old test files that the task changed. None when no allowed file changed. */
export function allowedWarning(run: Run): string[] {
  if (run.allowedTests.length === 0) return [];
  const changed = new Set(taskPaths(run.job.projectDir, run.base));
  const used = run.allowedTests.filter((p) => changed.has(p));
  const who = run.operatorAllowed === true ? "the operator" : "a human";
  return used.length === 0 ? [] : [`old test files changed with the permission of ${who}: ${used.join(", ")}`];
}
