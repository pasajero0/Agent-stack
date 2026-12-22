/** Handles the stop signals of the program: it kills the live child groups, so none outlives it. */
import { killLiveGroups } from "./process-group.js";

/** The signals that end a run: SIGHUP (the terminal closed) ends it the same way SIGTERM does. */
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** What a caller with more to clean up adds; the runner adds nothing. */
export interface SignalHooks {
  /** The first signal, before the abort. */
  beforeAbort?: () => void;
  /** An uncaught error or process 'exit', after the live groups are killed. */
  atEnd?: () => void;
}

/**
 * SIGINT/SIGTERM/SIGHUP abort the returned signal and kill the live child groups (`killLiveGroups`). A second signal
 * exits 1 at once. Defect 49: an uncaught exception or unhandled rejection, and process 'exit', also kill the live
 * groups, so no check or call outlives the program.
 */
export function abortOnSignals(hooks: SignalHooks = {}): { signal: AbortSignal; dispose: () => void } {
  const ac = new AbortController();
  const on = (): void => {
    if (ac.signal.aborted) process.exit(1);
    // Before the abort: the abort kills the check's group at once (runCheck), and the group kill ends parents.
    hooks.beforeAbort?.();
    ac.abort();
    killLiveGroups();
  };
  // Synchronous; 'uncaughtExceptionMonitor' also sees an unhandled rejection and keeps Node's own exit and message.
  const onEnd = (): void => {
    killLiveGroups();
    hooks.atEnd?.();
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
