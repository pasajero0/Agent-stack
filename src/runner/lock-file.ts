/**
 * The lock of a run of the runner, `.claude/tmp/runs/lock` with `{ id, pid }`: one run at a time in a repository. The hook
 * spec-gate reads the same path, so neither the path nor the content changes.
 */
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../shared/errors.js";
import { isRunId } from "../shared/run-id.js";
import { isRecord } from "../utils/is-record.js";

const runsRoot = (projectDir: string): string => join(projectDir, ".claude", "tmp", "runs");

function checkId(id: string): void {
  if (!isRunId(id)) throw new RunError(`Bad run id ${JSON.stringify(id)}: expected r-<yyyymmdd>-<hhmmss>.`, 1);
}

const lockPath = (projectDir: string): string => join(runsRoot(projectDir), "lock");

const isCode = (e: unknown, code: string): boolean => e instanceof Error && (e as NodeJS.ErrnoException).code === code;

const lockTmp = (projectDir: string, pid: number): string => join(runsRoot(projectDir), `lock.${pid}.tmp`);

/**
 * Creates the lock atomically: the full `{id, pid}` goes to a temp file that is then hard-linked to
 * `lock` (link fails with EEXIST if a lock exists), so no reader ever sees an empty lock.
 * False when a lock already exists.
 */
export function acquireLock(projectDir: string, id: string, pid: number): boolean {
  checkId(id);
  mkdirSync(runsRoot(projectDir), { recursive: true });
  const tmp = lockTmp(projectDir, pid);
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

/**
 * `--resume` taking over an interrupted run's lock, compare-and-swap style. `seen` is the lock the caller
 * judged stale (what `readLock` returned).
 *   1. Rename `lock` to a unique `lock.stale.<pid>.<ts>`: of two racers only one rename succeeds; ENOENT
 *      means the other won.
 *   2. The moved file must still be `seen`: a second, later takeover would otherwise move the winner's
 *      fresh lock away. On a mismatch the moved lock is linked back (unless a lock exists again).
 *   3. `acquireLock`, then delete the stale file.
 * Losing at any step is a `RunError(1)`.
 */
export function takeOverLock(projectDir: string, id: string, pid: number, seen: { id: string; pid: number }): void {
  checkId(id);
  const lost = (): RunError => new RunError(`Another process took over run ${id} first; it is not resumed here.`, 1);
  const stale = join(runsRoot(projectDir), `lock.stale.${pid}.${Date.now()}`);
  try {
    renameSync(lockPath(projectDir), stale);
  } catch (e) {
    if (isCode(e, "ENOENT")) throw lost();
    throw e;
  }
  try {
    const moved = parseLock(readFileSync(stale, "utf8"));
    if (!moved || moved.id !== seen.id || moved.pid !== seen.pid) {
      try {
        linkSync(stale, lockPath(projectDir));
      } catch (e) {
        if (!isCode(e, "EEXIST")) throw e;
      }
      throw lost();
    }
    if (!acquireLock(projectDir, id, pid)) throw lost();
  } finally {
    rmSync(stale, { force: true });
  }
}

const isPid = (pid: unknown): pid is number => typeof pid === "number" && Number.isInteger(pid) && pid > 0;

function parseLock(text: string): { id: string; pid: number } | null {
  try {
    const v: unknown = JSON.parse(text);
    if (!isRecord(v)) return null;
    const { id, pid } = v;
    return typeof id === "string" && isRunId(id) && isPid(pid) ? { id, pid } : null;
  } catch {
    return null;
  }
}

/** The lock's id and pid; null when missing, unparsable, the id is malformed or the pid is not a positive integer. */
export function readLock(projectDir: string): { id: string; pid: number } | null {
  try {
    return parseLock(readFileSync(lockPath(projectDir), "utf8"));
  } catch {
    return null;
  }
}

export function releaseLock(projectDir: string): void {
  rmSync(lockPath(projectDir), { force: true });
}
