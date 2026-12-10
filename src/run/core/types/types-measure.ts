/** Measurement types of the driver (`agent-stack run`). */
// F1: this file imports nothing. `types.ts` imports and re-exports it; it imports neither, so no cycle.

/** One measurement before gate:accept (measure2). */
export type MeasureName = "tests" | "full" | "health" | "trace";

/** What one measurement gave; `exit` is null and `skipped` true for an empty command (m7). */
export interface MeasureResult {
  name: MeasureName;
  cmd: string;
  exit: number | null;
  skipped: boolean;
  /** The last lines of its output (`CheckRun.tail`). */
  tail: string;
  /** Q1: true when the run did not run the command again but reused the green result of the last check on the same tree. */
  reused?: boolean;
  /** The commit the reused full check ran green on (a document-only change since then). */
  reusedFrom?: string;
  /** The command that ran this one (commands.full covering commands.test); this measurement did not run on its own. */
  coveredBy?: string;
}

/** The final check and the measurements of one measure source (measure2 Contract "Run file"). */
export interface Measures {
  /** The HEAD commit, plus a hash of the uncommitted changes outside `.claude/tmp` (the accept source). */
  source: string;
  /** The final check, null when the mode has none. */
  final: { cmd: string; exit: number; tail: string } | null;
  results: MeasureResult[];
}
