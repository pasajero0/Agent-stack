/**
 * The own process set of one call or one check (watch1): the processes the driver counts as started by it, each a
 * pid with its start time. Cleanup (`leftovers.ts`) kills the entries a reading still shows as the same process.
 * The process watch fills the set while the call or check runs.
 */

import { procKey, protectedPids } from "./leftovers.js";
import type { ProcessIo } from "../../../adapters/process/proc-list.js";
import type { OwnSet, ProcEntry } from "../../core/types/types.js";

/**
 * The own process set of the child `child`. `add` applies the child rule, the mark rule (the own token among the
 * `,` tokens of the run mark), then the parent rule until no entry joins. A zombie, a protected pid or an entry with
 * no start time never joins. Entries stay for the life of the set.
 */
export function ownSet(child: number, ownToken: string): OwnSet {
  return processSet((e) => (e.pid === child && e.ppid === process.pid) || (e.owner !== null && e.owner.split(",").includes(ownToken)));
}

/**
 * stop1 AC-5: the process set of a driver killed with SIGKILL. An entry joins when one `,` token of its run mark holds
 * `match` (`deadDriverToken`), then by the parent rule, as in `ownSet`.
 */
export function deadDriverSet(match: (token: string) => boolean): OwnSet {
  return processSet((e) => e.owner !== null && e.owner.split(",").some(match));
}

/** A process set: an entry joins by `direct`, then by the parent rule until no entry joins. */
function processSet(direct: (e: ProcEntry) => boolean): OwnSet {
  const entries = new Map<string, { pid: number; start: string }>();
  const has = (e: ProcEntry): boolean => e.start !== null && entries.has(procKey(e.pid, e.start));

  return {
    add(list) {
      const skip = protectedPids(list);
      const joined: ProcEntry[] = [];
      const join = (e: ProcEntry & { start: string }): void => {
        entries.set(procKey(e.pid, e.start), { pid: e.pid, start: e.start });
        joined.push(e);
      };
      const open = list.filter(
        (e): e is ProcEntry & { start: string } => e.start !== null && !e.zombie && !skip.has(e.pid) && !has(e),
      );
      const rest: (ProcEntry & { start: string })[] = [];
      for (const e of open) {
        if (direct(e)) join(e);
        else rest.push(e);
      }
      const byPid = new Map(list.map((e) => [e.pid, e]));
      let waiting = rest;
      for (let grew = true; grew; ) {
        grew = false;
        const next: typeof waiting = [];
        for (const e of waiting) {
          const parent = byPid.get(e.ppid);
          if (parent && has(parent)) {
            join(e);
            grew = true;
          } else next.push(e);
        }
        waiting = next;
      }
      return joined;
    },
    members() {
      return [...entries.values()].map((e) => ({ ...e }));
    },
  };
}

export interface ProcessWatch {
  readonly set: OwnSet;
  /** Stops the timer; waits for a reading in flight and adds it. */
  stop(): Promise<void>;
  /** Stops the timer at once; a reading in flight is dropped (the exit path). */
  stopNow(): void;
}

/** The time from the end of one watch reading to the start of the next, in ms. */
const WATCH_GAP_MS = 2000;

const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * The process watch of one call or check (watch1): the first reading at once, each next one 2 s after the last one
 * ended, one at a time, through `readAsync()` only; each reading goes into `set`. The timer is `unref`. A reading
 * error or a rejection stops the watch and calls `onError(reason)` once; a rejection never goes unhandled.
 */
export function startWatch(io: ProcessIo, set: OwnSet, onError: (reason: string) => void): ProcessWatch {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: Promise<void> | null = null;
  let ended = false;
  let dropped = false;
  let failed = false;

  const clear = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const fail = (reason: string): void => {
    ended = true;
    clear();
    if (failed || dropped) return;
    failed = true;
    onError(reason);
  };

  const readOnce = async (): Promise<void> => {
    let list: Awaited<ReturnType<ProcessIo["readAsync"]>>;
    try {
      list = await io.readAsync();
    } catch (err) {
      fail(reasonOf(err));
      return;
    }
    if (dropped) return;
    if ("error" in list) {
      fail(list.error);
      return;
    }
    set.add(list);
    if (ended) return;
    timer = setTimeout(next, WATCH_GAP_MS);
    timer.unref();
  };

  function next(): void {
    timer = undefined;
    if (ended) return;
    current = readOnce()
      .catch((err: unknown) => fail(reasonOf(err)))
      .finally(() => {
        current = null;
      });
  }

  next();
  return {
    set,
    async stop() {
      ended = true;
      clear();
      if (current) await current;
    },
    stopNow() {
      ended = true;
      dropped = true;
      clear();
    },
  };
}
