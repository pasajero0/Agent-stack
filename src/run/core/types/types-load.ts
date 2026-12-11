/** Load guard types of the driver (`agent-stack run`). */
// F1: this file imports nothing. `types.ts` imports and re-exports it; it imports neither, so no cycle.

/** Why the driver stopped at gate:limit `load`: the last reading, the two limits and the wait in seconds. */
export interface LoadStop {
  load: number;
  maxLoad: number;
  loadResume: number;
  waitedSec: number;
}

/** The load guard values of `gates.json → run`, defaults filled in. */
export interface LoadSettings {
  /** Above this 1-minute load average the driver prints one warning line. */
  loadWarn: number;
  /** Above this load before a step the driver cleans up and waits (the load pause). */
  maxLoad: number;
  /** The load pause waits until the load is below this. */
  loadResume: number;
}
