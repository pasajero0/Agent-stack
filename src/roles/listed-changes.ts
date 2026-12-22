/** The changes to existing tests that a writer lists with a reason (`testChanges` in its output). */
import { isRecord } from "../utils/is-record.js";
import type { CommitType } from "./answer-schemas.js";

/** Q1: a change to an existing test that the task orders; the test (`file:test name`) and the reason. */
interface ListedChange {
  test: string;
  reason: string;
}

/** The fields every implement output has. */
export interface ImplementBase {
  /** Q1: each change to an existing test that the task's text or criterion orders. */
  testChanges?: ListedChange[];
  report: string;
  commit: { type: CommitType; subject: string };
  needsHumanDecision: string[];
}

/** The `testChanges` field of an implement output: left out when there is none; else the mismatch text. */
export function listedField(v: unknown): Pick<ImplementBase, "testChanges"> | string {
  const listed: ListedChange[] = [];
  for (const c of Array.isArray(v) ? v : []) {
    if (!isRecord(c) || typeof c.test !== "string" || typeof c.reason !== "string" || c.test.trim() === "" || c.reason.trim() === "") {
      return "testChanges must be {test, reason}[], both non-empty";
    }
    listed.push({ test: c.test, reason: c.reason });
  }
  return listed.length > 0 ? { testChanges: listed } : {};
}
