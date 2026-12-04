/** Types that other run modules own (spec flow, routing, run env, spec output, cleanup record, process entry). */
// Q1, F1: this file imports only `types-steps.ts`, which imports nothing. `types.ts` re-exports these types,
// and the owning modules (spec-flow, routing, env, schemas, leftovers, process-watch) import them from there.
import type { Next } from "./types-steps.js";

/** How a human approves a spec; `spec-flow.ts` holds the list of names. */
export type SpecFlow = "merge" | "branch";

export type Tier = "S" | "M" | "L";

export type Complexity = "low" | "medium" | "high";

/** A routing that passed `checkRouting`: every value is a route string. */
export type Routing = Record<Tier, Record<Complexity, string>> & { retry: string; risky: string; scout: string };

export interface RunEnv {
  platform: string;
  release: string;
  node: string;
  agentStack: string;
  /** First line of `claude --version`, or null when it cannot be read. */
  claude: string | null;
}

/** What the spec role returns (schemas.ts re-exports it). */
export interface SpecOutput {
  specPath: string;
  summary: string;
  needsHumanDecision: string[];
  /** Full review passes the spec role made, 0..3. */
  fullPasses: number;
  findings: SpecReviewFinding[];
  excerpts: string;
}

export interface SpecReviewFinding {
  severity: "critical" | "warning" | "suggestion";
  status: "open" | "closed";
  section: string;
  line: string;
  text: string;
}

/** Which end ran a cleanup. */
export type CleanupWhen = "call" | "check" | "end" | "resume" | "load";

/** One entry of `run.cleanups`. */
export interface CleanupRecord {
  at: string;
  step: Next;
  when: CleanupWhen;
  count: number;
  failed: number;
  killed: { name: string; ageSec: number | null }[];
}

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
