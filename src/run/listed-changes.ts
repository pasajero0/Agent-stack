/**
 * Q1: the changes to existing tests that the implementer lists with a reason (`testChanges` in its output), and
 * the lines the review gets about changed tests and a replaced verify. It lives here because `schemas.ts` and
 * `prompts.ts` are over the 300-line limit (ADR 0012).
 */
import { isRecord } from "../utils/is-record.js";
import type { CommitType } from "./role-schemas.js";

/** Q1: a change to an existing test that the task orders; the test (`file:test name`) and the reason. */
export interface ListedChange {
  test: string;
  reason: string;
}

/**
 * Q1: the removed or changed test titles in a unified diff that name an acceptance criterion id (AC-3, AC_3); such a
 * test pins a spec decision. It reads the diff of the test file, not the text the implementer listed.
 */
export function removedAcTitles(diff: string): string[] {
  const lines = diff.split(/\r?\n/);
  // A line that comes back with the same text, only moved in its indentation, is no change of the title.
  const added = new Set(lines.filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1).trim()));
  return lines
    .filter((l) => l.startsWith("-") && !l.startsWith("---"))
    .map((l) => l.slice(1).trim())
    .filter((l) => !added.has(l))
    .filter((l) => /\b(?:it|test|describe|def)\b/.test(l) && /(?:^|[^A-Za-z0-9])AC[-_]\d+(?![0-9])/.test(l));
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

/** The review prompt lines for a verify a human replaced and for the test changes the implementer listed. */
export function reviewChangeLines(p: { verifyChanges?: { from: string; to: string }[]; listedChanges?: string[] }): string[] {
  const verify = p.verifyChanges ?? [];
  const listed = p.listedChanges ?? [];
  return [
    ...verify.map((c) => `A human replaced this task's verify at gate:limit: \`${c.from}\` → \`${c.to}\`.`),
    ...(verify.length > 0 ? [""] : []),
    ...(listed.length > 0
      ? [
          "The implementer changed existing tests and listed each change with a reason. The driver did not stop for them. Check each one against the task text and criteria; a change the task does not order is a critical finding. A listed test covers its whole file, so check every test change in that file in the diff:",
          ...listed.map((c) => `- ${c}`),
          "",
        ]
      : []),
  ];
}
