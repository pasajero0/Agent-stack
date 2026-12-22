/**
 * The process watch of the driver (watch1): it fills the own process set (`src/adapters/process/process-watch.ts`)
 * while a call or check runs.
 */

import { processSet } from "../../../adapters/process/process-watch.js";
import type { ProcessIo } from "../../../adapters/process/proc-list.js";
import type { OwnSet } from "../../core/types/types.js";

export { ownSet } from "../../../adapters/process/process-watch.js";

/**
 * stop1 AC-5: the process set of a driver killed with SIGKILL. An entry joins when one `,` token of its run mark holds
 * `match` (`deadDriverToken`), then by the parent rule, as in `ownSet`.
 */
export function deadDriverSet(match: (token: string) => boolean): OwnSet {
  return processSet((e) => e.owner !== null && e.owner.split(",").some(match));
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
