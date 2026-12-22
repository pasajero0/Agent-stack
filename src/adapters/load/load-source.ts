/**
 * The load source of the driver (Q1 load guard): the 1-minute load average, the waits and the timings of the load pause.
 * Tests pass a fake `LoadIo`; the real one reads `os.loadavg()`, and never on Windows, which has no load average.
 */
import { loadavg } from "node:os";

export interface LoadIo {
  /** The 1-minute load average, or null when the platform has none. */
  read(): number | null;
  /** Waits `ms`; ends early when `signal` aborts. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  /** The gap between two readings while a check runs. */
  minuteMs: number;
  /** The gap between two readings while the load pause waits. */
  pollMs: number;
  /** How long the load pause waits for the load to fall before it stops the run. */
  holdMs: number;
}

function sleepFor(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

/** The real source. `platform` defaults to `process.platform`; on win32 `read` is null and `os.loadavg` is never called. */
export function realLoad(platform: NodeJS.Platform = process.platform): LoadIo {
  return {
    read: () => (platform === "win32" ? null : (loadavg()[0] ?? null)),
    sleep: sleepFor,
    minuteMs: 60_000,
    pollMs: 30_000,
    holdMs: 10 * 60_000,
  };
}

/** A load as the lines show it: two decimals. */
export const loadText = (n: number): string => n.toFixed(2);
