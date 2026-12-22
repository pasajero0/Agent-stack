/**
 * Leftover processes of a run (stop1). The run mark: `AGENT_STACK_OWNER`, which the driver puts into the
 * environment of every claude call and every check, so everything they start inherits it. The process list itself
 * (reading and parsing) is in `proc-list.ts`.
 */

import { clock } from "../../core/rules/time.js";
import type { ProcessIo } from "../../../adapters/process/proc-list.js";
import { MARK_TOKEN, protectedPids, type CleanupResult } from "../../../adapters/process/leftovers.js";
import type { CleanupRecord, CleanupWhen, Next, ProcEntry } from "../../core/types/types.js";

export { cleanup, cleanupIsOff, cleanupOn, markCheckOnce, ownerValue, turnCleanupOff } from "../../../adapters/process/leftovers.js";
export type { CleanupResult };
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

/** The line the driver prints when cleanup turns off (watch1 Contract, "Cleanup off"). */
export const cleanupOffLine = (reason: string): string =>
  `Cleanup is off: the driver cannot read the process list here (${reason}). It cannot find processes this run leaves behind. Run the driver from a terminal outside the sandbox.`;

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

/** The most `killed` entries in one record, and names in one line (AC-25). */
const MAX_KILLED = 20;
const MAX_NAMES = 5;

function holds(owner: string | null, match: TokenMatch): boolean {
  if (owner === null) return false;
  const test = typeof match === "string" ? (t: string) => t === match : match;
  return owner.split(",").some(test);
}

/** One read of the list: the entries that hold the match, without zombies, pid 1, the driver and its ancestors. */
export function scan(io: ProcessIo, match: TokenMatch): ProcEntry[] | { error: string } {
  const list = io.read();
  if ("error" in list) return list;
  const skip = protectedPids(list);
  return list.filter((e) => !e.zombie && !skip.has(e.pid) && holds(e.owner, match));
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
