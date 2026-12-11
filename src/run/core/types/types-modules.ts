/** Types that other run modules own (run config, spec flow, routing, run env, spec output, cleanup record, process entry). */
// Q1, F1: this file imports only `types-load.ts` and `types-steps.ts`, which import nothing. `types.ts` re-exports
// these types (not `RunConfig`: import it from here), and the owning modules import them from there.
import type { Severity } from "../config/lists.js";
import type { LoadSettings } from "./types-load.js";
import type { Next } from "./types-steps.js";

/** `{calls: n}`, `{usd: n}` or `"off"`. */
export type Fuse = { calls: number } | { usd: number } | "off";

/** gates.json values the driver needs, with the `run` key's defaults filled in. */
export interface RunConfig extends LoadSettings {
  maxTurns: number;
  fuse: Fuse;
  stepTimeoutMin: number;
  checkTimeoutMin: number;
  /**
   * Q1: minutes a check may print no new line before the driver stops it as hung and runs it once more. The default is
   * 0, which is off. The limit needs check commands that print progress, such as `vitest --reporter=verbose`.
   */
  checkSilentMin: number;
  /** Q1: minutes a call may print nothing, with no Bash tool open, before the driver stops it and starts it again. */
  quietTimeoutMin: number;
  smallReviewLines: number;
  /** cycle1: the attempts one task may use, shared by every kind of failure (default 2). */
  attempts: number;
  /** Q1: minutes the machine stays awake while the driver waits at a gate; 0 means 12 hours at most (default 20). */
  awakeAtGateMin: number;
  /** cycle1: `run.reviewSkip`, the paths and line limit of a diff that needs no review; null when absent. */
  reviewSkip: { paths: string[]; maxLines: number } | null;
  /** `testFile`: a prefix that runs the test files given after it (e.g. `pnpm vitest run`); the implement role may use it. */
  commands: { test: string; lint: string; testFile?: string; related?: string; full?: string; /** Commands that write files from the code; the driver runs them after each implement call. */ generate?: string[] };
  lintMatch: string[];
  /** Test files (`gates.json → testGlobs`): their tests are frozen at a task's base (AC-66). */
  testGlobs: string[];
  specsDir: string;
  adrDir: string;
  baseBranch: string;
  /** `gates.json → specFlow` (AC-83). */
  specFlow: SpecFlow;
  stagePattern: string;
  /** The glossary file: the spec role may edit it, and `trace --terms` checks against it; "" for none (AC-8, AC-59). */
  glossary: string;
  /** `gates.json → routing`, checked when the run starts or resumes (effort1 AC-1). */
  routing: Routing;
}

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
  severity: Severity;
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
