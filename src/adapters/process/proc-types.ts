/** The types of one reading of the process list and of the own process set (`leftovers.ts`, `process-watch.ts`). */

/** Which end ran a cleanup. */
export type CleanupWhen = "call" | "check" | "end" | "resume" | "load";

/** One process of a reading of the process list. */
export interface ProcEntry {
  pid: number;
  ppid: number;
  pgid: number;
  zombie: boolean;
  ageSec: number | null;
  name: string;
  owner: string | null;
  /** The start time; null when the list does not give it. */
  start: string | null;
}

/** The own process set of one call or one check (watch1). */
export interface OwnSet {
  /** Applies the three rules to one reading; returns the entries that joined. */
  add(list: ProcEntry[]): ProcEntry[];
  /** The set entries: pid and start time. */
  members(): { pid: number; start: string }[];
}
