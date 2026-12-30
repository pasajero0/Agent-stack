/**
 * The mark of a live run that the hook spec-gate reads (`runner_run_on_branch` in `gates-lib.sh`): the lock `.claude/tmp/runs/lock`
 * and the file `.claude/tmp/workflow-runs/<id>/run.json`. The runner writes them for its own run; the step `hidden` writes them in the
 * base copy. Both use these functions, so the two files have one writer.
 */
import { linkSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { RunError } from "./errors.js";
import { isRunId } from "./run-id.js";

/** The runs folder of the project and the lock in it; the hooks read the same paths. */
export const runsRoot = (projectDir: string): string => join(projectDir, ".claude", "tmp", "runs");

export const lockPath = (projectDir: string): string => join(runsRoot(projectDir), "lock");

export const runFileOf = (projectDir: string, id: string): string => join(projectDir, ".claude", "tmp", "workflow-runs", id, "run.json");

/** Throws a RunError when the id is not of the form r-<yyyymmdd>-<hhmmss>. */
export function checkId(id: string): void {
  if (!isRunId(id)) throw new RunError(`Bad run id ${JSON.stringify(id)}: expected r-<yyyymmdd>-<hhmmss>.`, 1);
}

/** Does the error carry this errno code (for example EEXIST)? */
export const isCode = (e: unknown, code: string): boolean => e instanceof Error && (e as NodeJS.ErrnoException).code === code;

/**
 * Creates the lock atomically: the full `{id, pid}` goes to a temp file that is then hard-linked to
 * `lock` (link fails with EEXIST if a lock exists), so no reader ever sees an empty lock.
 * False when a lock already exists.
 */
export function acquireLock(projectDir: string, id: string, pid: number): boolean {
  checkId(id);
  mkdirSync(runsRoot(projectDir), { recursive: true });
  const tmp = join(runsRoot(projectDir), `lock.${pid}.tmp`);
  writeFileSync(tmp, JSON.stringify({ id, pid }));
  try {
    linkSync(tmp, lockPath(projectDir));
    return true;
  } catch (e) {
    if (isCode(e, "EEXIST")) return false;
    throw e;
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** Atomic: a temp file, then a rename; the hook never reads half a file. */
export function writeRunFile(dir: string, id: string, branch: string | null, status: "running" | "ended"): void {
  const file = runFileOf(dir, id);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ id, branch, status }, null, 2) + "\n");
  renameSync(tmp, file);
}
