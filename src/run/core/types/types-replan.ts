/** The types of the replan marker of a run. */
import type { Next } from "./types-steps.js";

/** The replan marker (replan1): set at `p` on gate:spec-approve, removed when gate:plan-approve approves the replanned plan. */
export interface Replan {
  /** The step the run was at when `p` was answered. */
  from: Next;
  /** The git blob id of the spec before the change. */
  before: string;
  /** ISO time. */
  at: string;
  /** The open sub-task, or null. */
  task: string | null;
  /** The replan patch path, or null. */
  patch: string | null;
  finished: boolean;
}
