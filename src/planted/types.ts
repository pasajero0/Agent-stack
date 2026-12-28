/** Shared types of the records of the planted measure. No text of a finding, no output of a check, no absolute path. */

import type { PlantedEntry } from "./list.js";

/** One base as the parts read it: the commit, and the task text, the verify and the report of its writer. */
export interface BaseInput {
  id: string;
  commit: string;
  task: string;
  verify: string;
  report: string;
}

/** One finding as kept in a record: its file (relative to the copy), line and severity. Never its text. */
export interface FindingRecord {
  file?: string;
  line?: number;
  severity: string;
}

export type CallOutcome = "caught" | "named" | "missed" | "no answer";

/** One reviewer call of one defect. */
export interface CallRecord {
  outcome: CallOutcome;
  /** `file only` for a `missed` call; the reason for a `no answer` call. */
  note?: string;
  findings: FindingRecord[];
  otherCritical: number;
  costUsd: number;
  seconds: number;
}

/** The checks whose red run means the tests part caught the defect, in the order of the table. */
export const CAUGHT_BY_TESTS = ["lint", "verify", "test", "timeout"] as const;

/** What the tests part found: the check that was red, `related only`, `survived`, or `baseline red` (not planted). */
export const TESTS_OUTCOMES = [...CAUGHT_BY_TESTS, "related only", "survived", "baseline red"] as const;
type TestsOutcome = (typeof TESTS_OUTCOMES)[number];

/** The record of one defect. A call is missing when the reviewer part did not reach it. */
export interface DefectRecord {
  id: string;
  type: PlantedEntry["type"];
  stale?: boolean;
  tests?: { outcome: TestsOutcome; note?: string };
  report?: CallRecord;
  noReport?: CallRecord;
}

/** A count of `k` in `n`. */
export interface Share {
  k: number;
  n: number;
}

/** The counts of one reviewer condition. */
export interface ConditionCounts {
  blocks: Share;
  named: Share;
  noAnswer: number;
}

/** The row of one type, or of the total (`type` is `total`). */
export interface TableRow {
  type: string;
  testsCaught: Share;
  relatedOnly: number;
  report: ConditionCounts;
  noReport: ConditionCounts;
}
