import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, cleanupIsOff, cleanupLine, cleanupRecord, type ProcessIo } from "../leftovers.js";
import { killLiveGroups } from "../process-group.js";
import type { ProcessWatch } from "../process-watch.js";
import { runDir, writeRun } from "../store.js";
import type { RunFile } from "../types.js";

/** The signals that end a run: SIGHUP (the terminal closed) ends it the same way SIGTERM does. */
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** A live watch (watch1): a process watch the engine started whose call or check is not cleaned up yet. */
export interface LiveWatch {
  run: RunFile;
  projectDir: string;
  io: ProcessIo;
  watch: ProcessWatch;
  /** The spawned child; its group is killed already, so cleanup does not count its members. */
  child: number;
}

const liveWatches = new Set<LiveWatch>();

/**
 * watch1 AC-8: records a live watch for the driver's end path. Returns the remove function: true when the watch was
 * still live, false when the end path took it already (it is cleaned up then).
 */
export function registerWatch(w: LiveWatch): () => boolean {
  liveWatches.add(w);
  return () => liveWatches.delete(w);
}

/**
 * watch1 AC-8: the driver ends (process 'exit', an uncaught error or unhandled rejection) while watches run: each live
 * watch leaves the registry (so it is cleaned once), stops at once, and gets a synchronous cleanup with when `end`.
 * A cleanup that counts adds its record to the watch's run, writes the run file, prints the line to stderr and
 * appends it to `progress.log`. A watch whose io is in the cleanup-off state is skipped. Errors are ignored: the
 * driver is already ending.
 */
function cleanUpLiveWatches(): void {
  for (const w of [...liveWatches]) {
    liveWatches.delete(w);
    try {
      w.watch.stopNow();
      if (cleanupIsOff(w.io)) continue;
      const record = cleanupRecord(cleanup(w.io, w.watch.set, "end", w.child), w.run.next);
      if (record === null) continue;
      (w.run.cleanups ??= []).push(record);
      writeRun(w.projectDir, w.run);
      const line = cleanupLine(record);
      console.error(line);
      try {
        appendFileSync(join(runDir(w.projectDir, w.run.id), "progress.log"), `${new Date().toISOString()}\t${w.run.next}\t${line}\n`);
      } catch {
        // A full disk or a removed folder: the record is in the run file.
      }
    } catch {
      // The driver is ending; the next watch still gets its cleanup.
    }
  }
}

/**
 * SIGINT/SIGTERM/SIGHUP abort the returned signal: the current call is killed, the run file written, exit 1
 * (AC-51). A second signal exits at once. Defect 49: every signal, an uncaught exception or unhandled rejection,
 * and process 'exit' also kill the live child groups (`killLiveGroups`), so no check or call outlives the driver.
 * watch1 AC-7: the first signal leaves the live watches to the engine, whose call or check ends as aborted and cleans
 * up with when `call` or `check`. AC-8: an uncaught error and process 'exit' then clean up each live watch.
 */
export function abortOnSignals(): { signal: AbortSignal; dispose: () => void } {
  const ac = new AbortController();
  const on = (): void => {
    if (ac.signal.aborted) process.exit(1);
    ac.abort();
    killLiveGroups();
  };
  // Synchronous; 'uncaughtExceptionMonitor' also sees an unhandled rejection and keeps Node's own exit and message.
  const onEnd = (): void => {
    killLiveGroups();
    cleanUpLiveWatches();
  };
  for (const s of SIGNALS) process.on(s, on);
  process.on("uncaughtExceptionMonitor", onEnd);
  process.on("exit", onEnd);
  return {
    signal: ac.signal,
    dispose: () => {
      for (const s of SIGNALS) process.off(s, on);
      process.off("uncaughtExceptionMonitor", onEnd);
      process.off("exit", onEnd);
    },
  };
}
