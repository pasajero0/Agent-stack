/**
 * The story lock (`story.lock` in `workflow-runs`): one story command at a time in a repository. The file is made like the lock of
 * a run: the full text goes to a temp file, which is then hard-linked, so no reader sees an empty lock. A dead lock is taken over by
 * renaming it to a unique name and comparing it with the one judged dead, so two calls never take over one lock.
 */
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pidAlive } from "../run/core/run-file/store.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
import { isRecord } from "../utils/is-record.js";
import { isClosedFolder, SANDBOX } from "./lock.js";

/** The lock of the story command, or the reasons it is refused. `release` frees it when it is still ours. */
export type StoryLock = { ok: true; release: (nothingWritten: boolean) => void } | { ok: false; reasons: string[] };

const lockPath = (dir: string): string => join(dir, WORKFLOW_RUNS_DIR, "story.lock");

function ownerOf(text: string | null): number | null {
  if (text === null) return null;
  try {
    const v: unknown = JSON.parse(text);
    return isRecord(v) && Number.isInteger(v.pid) && (v.pid as number) > 0 ? (v.pid as number) : null;
  } catch {
    return null;
  }
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/** Links a temp file with the full text to `file`; false when the lock is there. */
function acquire(file: string, text: string): boolean {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  try {
    linkSync(tmp, file);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** Removes the empty folders that this call made, from `workflow-runs` up to `top`: a refused story leaves nothing. */
function removeMadeFolders(dir: string, top: string): void {
  for (let p = join(dir, WORKFLOW_RUNS_DIR); ; p = dirname(p)) {
    try {
      rmdirSync(p);
    } catch {
      return;
    }
    if (p === top) return;
  }
}

const LOST = ["another story command took the lock first; nothing is changed"];

/** Takes over the lock that was judged dead (`seen` is its text). Null when it is ours now. */
function takeOver(file: string, text: string, seen: string): string[] | null {
  const moved = `${file}.stale.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}`;
  try {
    renameSync(file, moved);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return LOST;
    throw e;
  }
  try {
    if (readText(moved) !== seen) {
      try {
        linkSync(moved, file);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
      return LOST;
    }
    return acquire(file, text) ? null : LOST;
  } finally {
    rmSync(moved, { force: true });
  }
}

/** A lock that a dead call left, or one that cannot be read, is taken over; the lock of a live pid refuses. */
function claim(file: string, text: string): string[] | null {
  if (acquire(file, text)) return null;
  const seen = readText(file);
  if (seen === null) return acquire(file, text) ? null : LOST;
  const pid = ownerOf(seen);
  if (pid !== null && pidAlive(pid)) {
    return [`a story command is working (pid ${pid}); one story command at a time`, `if that pid is not agent-stack (the system reused the number), delete the file ${file} and call the command again`];
  }
  return takeOver(file, text, seen);
}

export function takeStoryLock(dir: string, plan: string): StoryLock {
  const file = lockPath(dir);
  const text = JSON.stringify({ pid: process.pid, plan });
  let top: string | undefined;
  try {
    top = mkdirSync(join(dir, WORKFLOW_RUNS_DIR), { recursive: true });
    const refused = claim(file, text);
    if (refused !== null) return { ok: false, reasons: refused };
  } catch (e) {
    if (isClosedFolder(e)) return { ok: false, reasons: [SANDBOX] };
    throw e;
  }
  const release = (nothingWritten: boolean): void => {
    if (ownerOf(readText(file)) === process.pid) rmSync(file, { force: true });
    if (nothingWritten && top !== undefined) removeMadeFolders(dir, top);
  };
  return { ok: true, release };
}
