/**
 * Leftover processes of a run (stop1). The run mark: `AGENT_STACK_OWNER`, which the program puts into the
 * environment of every claude call and every check, so everything they start inherits it. The process list itself
 * (reading and parsing) is in `proc-list.ts`.
 */

import type { ProcessIo } from "./proc-list.js";
import type { CleanupWhen, OwnSet, ProcEntry } from "./proc-types.js";

export { realProcesses, type ProcessIo } from "./proc-list.js";
export type { CleanupWhen };

/** The mark-check answer per io, for the life of the process: null passed, a string is the cleanup-off reason. */
const markAnswers = new WeakMap<ProcessIo, string | null>();

/**
 * The mark check of one io, asked once per process (stop1): later calls give the stored answer. An io that is off
 * keeps its reason and never passes again.
 */
export function markCheckOnce(io: ProcessIo): string | null {
  if (markAnswers.has(io)) return markAnswers.get(io) ?? null;
  const answer = io.markCheck();
  markAnswers.set(io, answer);
  return answer;
}

/** watch1: cleanup is on for this io (its mark check passed and no reading error turned it off since). */
export const cleanupOn = (io: ProcessIo): boolean => markCheckOnce(io) === null;

/** watch1 AC-8: this io is in the cleanup-off state; unlike `cleanupOn`, it never runs the mark check. */
export const cleanupIsOff = (io: ProcessIo): boolean => typeof markAnswers.get(io) === "string";

/**
 * watch1 AC-15: a reading error turns cleanup off for this io, for the life of the process. False when it was off
 * already, so the caller prints the cleanup-off line once.
 */
export function turnCleanupOff(io: ProcessIo, reason: string): boolean {
  if (typeof markAnswers.get(io) === "string") return false;
  markAnswers.set(io, reason);
  return true;
}

/** One entry of the run mark: `<run id>:<driver pid>`. */
export const MARK_TOKEN = /^r-[0-9]{8}-[0-9]{6}:[1-9][0-9]*$/;

/** The most tokens one run mark holds, the own token included (AC-23). */
const MARK_LIMIT = 8;

/**
 * The value of `AGENT_STACK_OWNER` the driver gives a child (AC-1, AC-23): the parts of the driver's own
 * inherited value that are mark tokens, in their order, then the own token `<runId>:<pid>`; joined by `,`.
 * Other parts are dropped; of the inherited tokens only the last 7 stay, so the value holds at most 8.
 */
export function ownerValue(inherited: string | undefined, runId: string, pid: number): string {
  const kept = (inherited ?? "").split(",").filter((part) => MARK_TOKEN.test(part));
  return [...kept.slice(-(MARK_LIMIT - 1)), `${runId}:${pid}`].join(",");
}

/** What one cleanup did: the counted entries (in pid order), how many of them could not be killed, a read error. */
export interface CleanupResult {
  when: CleanupWhen;
  counted: ProcEntry[];
  failed: number;
  error: string | null;
}

/** The most scans in one cleanup (AC-24). */
const MAX_SCANS = 3;

/** The key of the same process (watch1): pid and start time. */
export const procKey = (pid: number, start: string): string => `${pid} ${start}`;

/** The protected pids: 1, the driver and its ancestors, by the ppid chain from `process.pid` in this list. */
export function protectedPids(list: ProcEntry[]): Set<number> {
  const parent = new Map(list.map((e) => [e.pid, e.ppid]));
  const out = new Set<number>([1]);
  let pid: number | undefined = process.pid;
  while (pid !== undefined && pid > 0 && !out.has(pid)) {
    out.add(pid);
    pid = parent.get(pid);
  }
  return out;
}

function killFailed(io: ProcessIo, pid: number): boolean {
  try {
    io.kill(pid);
    return false;
  } catch (err) {
    return (err as { code?: unknown } | null)?.code !== "ESRCH";
  }
}

/**
 * Kills the leftovers of an own process set (watch1). Each reading (at most 3, through `read()`): `set.add`, then
 * SIGKILL to each set entry the reading shows as the same process (pid and start time), not a zombie, not protected,
 * and not signalled yet. Stops at the first reading that signals no new pid. An entry in `group` (the group step one
 * just killed) gets SIGKILL but is not counted. A kill error other than ESRCH counts the pid as failed. Counted
 * entries carry the name and age of the latest reading that showed them alive.
 */
export function cleanup(io: ProcessIo, set: OwnSet, when: CleanupWhen, group?: number): CleanupResult {
  const signalled = new Set<string>();
  const counted = new Map<string, ProcEntry>();
  let failed = 0;
  let error: string | null = null;
  for (let i = 0; i < MAX_SCANS; i++) {
    const list = io.read();
    if ("error" in list) {
      error = list.error;
      break;
    }
    set.add(list);
    const own = new Set(set.members().map((m) => procKey(m.pid, m.start)));
    const skip = protectedPids(list);
    let fresh = 0;
    for (const e of list) {
      if (e.start === null || e.zombie || skip.has(e.pid)) continue;
      const key = procKey(e.pid, e.start);
      if (!own.has(key)) continue;
      if (counted.has(key)) counted.set(key, e);
      if (signalled.has(key)) continue;
      signalled.add(key);
      fresh++;
      const bad = killFailed(io, e.pid);
      if (group !== undefined && e.pgid === group) continue;
      counted.set(key, e);
      if (bad) failed++;
    }
    if (fresh === 0) break;
  }
  return { when, counted: [...counted.values()].sort((a, b) => a.pid - b.pid), failed, error };
}
