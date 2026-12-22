/**
 * Leftover processes of a run (stop1). The run mark: `AGENT_STACK_OWNER`, which the driver puts into the
 * environment of every claude call and every check, so everything they start inherits it. The process list itself
 * (reading and parsing) is in `proc-list.ts`.
 */

import { clock } from "../../core/rules/time.js";
import type { ProcessIo } from "../../../adapters/process/proc-list.js";
import type { CleanupRecord, CleanupWhen, Next, OwnSet, ProcEntry } from "../../core/types/types.js";

export {
  PS_MAX_BUFFER,
  etimeToAgeSec,
  linuxStart,
  markReason,
  parseLinuxStat,
  parseMacList,
  procName,
  psFailure,
  realProcesses,
  type ProcEntry,
  type ProcessIo,
} from "../../../adapters/process/proc-list.js";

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

/** The line the driver prints when cleanup turns off (watch1 Contract, "Cleanup off"). */
export const cleanupOffLine = (reason: string): string =>
  `Cleanup is off: the driver cannot read the process list here (${reason}). It cannot find processes this run leaves behind. Run the driver from a terminal outside the sandbox.`;

/** One entry of the run mark: `<run id>:<driver pid>`. */
const MARK_TOKEN = /^r-[0-9]{8}-[0-9]{6}:[1-9][0-9]*$/;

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

/** Which tokens a scan looks for: one exact token, or a test on each token (at `--resume`). */
export type TokenMatch = string | ((token: string) => boolean);

/**
 * stop1 AC-5: the tokens of a driver of run `runId` killed with SIGKILL: `<runId>:<P>` where P is not `self` and
 * `alive(P)` is false. Their processes are leftover processes; the next `--resume` kills them.
 */
export function deadDriverToken(runId: string, self: number, alive: (pid: number) => boolean): (token: string) => boolean {
  const prefix = `${runId}:`;
  return (token) => {
    if (!token.startsWith(prefix) || !MARK_TOKEN.test(token)) return false;
    const pid = Number(token.slice(prefix.length));
    return pid !== self && !alive(pid);
  };
}

export type { CleanupRecord, CleanupWhen };

/** What one cleanup did: the counted entries (in pid order), how many of them could not be killed, a read error. */
export interface CleanupResult {
  when: CleanupWhen;
  counted: ProcEntry[];
  failed: number;
  error: string | null;
}

/** The most scans in one cleanup (AC-24). */
const MAX_SCANS = 3;
/** The most `killed` entries in one record, and names in one line (AC-25). */
const MAX_KILLED = 20;
const MAX_NAMES = 5;

function holds(owner: string | null, match: TokenMatch): boolean {
  if (owner === null) return false;
  const test = typeof match === "string" ? (t: string) => t === match : match;
  return owner.split(",").some(test);
}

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

/** One read of the list: the entries that hold the match, without zombies, pid 1, the driver and its ancestors. */
export function scan(io: ProcessIo, match: TokenMatch): ProcEntry[] | { error: string } {
  const list = io.read();
  if ("error" in list) return list;
  const skip = protectedPids(list);
  return list.filter((e) => !e.zombie && !skip.has(e.pid) && holds(e.owner, match));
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

/** The cleanup record, or null when the cleanup counted nothing. */
export function cleanupRecord(result: CleanupResult, step: Next, at: string = new Date().toISOString()): CleanupRecord | null {
  if (result.counted.length === 0) return null;
  return {
    at,
    step,
    when: result.when,
    count: result.counted.length,
    failed: result.failed,
    killed: result.counted.slice(0, MAX_KILLED).map((e) => ({ name: e.name, ageSec: e.ageSec })),
  };
}

/** The Contract's line of one cleanup record. */
export function cleanupLine(record: CleanupRecord): string {
  const k = record.count - record.failed;
  const names = record.killed
    .slice(0, MAX_NAMES)
    .map((e) => `${e.name} (${e.ageSec === null ? "?" : clock(e.ageSec)})`)
    .join(", ");
  const more = record.count > MAX_NAMES ? ` and ${record.count - MAX_NAMES} more` : "";
  const fail = record.failed > 0 ? `; could not kill ${record.failed}` : "";
  return `Cleanup after ${record.step} (${record.when}): killed ${k} leftover process${k === 1 ? "" : "es"} of this run: ${names}${more}${fail}`;
}
