/**
 * Typed parsing of the answers of a role: each `parse*` validates with `validateOutput` (answer-schemas.ts), then
 * returns the typed value or the mismatch text. Also what the runner reads from a parsed answer: whether a review
 * blocks, and the text of a test conflict.
 */
import { isRecord } from "../utils/is-record.js";
import {
  COMMIT_TYPES,
  isConflict,
  isStr,
  SEVERITIES,
  SPEC_VERDICTS,
  validateOutput,
  type CommitType,
  type ImplementStatus,
  type Severity,
  type SpecVerdict,
  type TestConflict,
} from "./answer-schemas.js";
import { listedField, type ImplementBase } from "./listed-changes.js";

export interface Finding {
  severity: Severity;
  text: string;
  file?: string;
  line?: number;
}

export interface ReviewOutput {
  spec: SpecVerdict;
  quality: "pass" | "fail";
  verifyProves: boolean;
  findings: Finding[];
}

/** A conflict comes exactly with TEST_CONFLICT (AC-64). */
export type ImplementOutput =
  | (ImplementBase & { status: Exclude<ImplementStatus, "TEST_CONFLICT">; conflict?: undefined })
  | (ImplementBase & { status: "TEST_CONFLICT"; conflict: TestConflict });

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter(isStr) : [];
}

function commitTypeOf(v: unknown): CommitType | null {
  return COMMIT_TYPES.find((t) => t === v) ?? null;
}

export function parseImplement(v: unknown): ImplementOutput | string {
  const err = validateOutput("implement", v);
  if (err !== null) return err;
  if (!isRecord(v) || !isRecord(v.commit) || !isStr(v.report) || !isStr(v.commit.subject)) return "output must be an object";
  const type = commitTypeOf(v.commit.type);
  if (type === null) return "commit must be {type, subject} with a known type";
  const listed = listedField(v.testChanges);
  if (isStr(listed)) return listed;
  const base: ImplementBase = { ...listed, report: v.report, commit: { type, subject: v.commit.subject }, needsHumanDecision: strings(v.needsHumanDecision) };
  if (v.status === "TEST_CONFLICT") {
    if (!isConflict(v.conflict)) return "TEST_CONFLICT needs conflict: {test, criterion, reason}, all non-empty";
    return { ...base, status: "TEST_CONFLICT", conflict: { test: v.conflict.test, criterion: v.conflict.criterion, reason: v.conflict.reason } };
  }
  if (v.status === "DONE" || v.status === "BLOCKED") return { ...base, status: v.status };
  return "status must be DONE, BLOCKED or TEST_CONFLICT";
}

export function parseReview(v: unknown): ReviewOutput | string {
  const err = validateOutput("review", v);
  if (err !== null) return err;
  if (!isRecord(v) || typeof v.verifyProves !== "boolean") return "output must be an object";
  const spec = SPEC_VERDICTS.find((s) => s === v.spec) ?? null;
  const quality = v.quality === "pass" || v.quality === "fail" ? v.quality : null;
  if (spec === null || quality === null) return "spec or quality is invalid";
  const findings: Finding[] = [];
  for (const f of Array.isArray(v.findings) ? v.findings : []) {
    if (!isRecord(f) || !isStr(f.text)) continue;
    const severity = SEVERITIES.find((s) => s === f.severity);
    if (severity === undefined) continue;
    const finding: Finding = { severity, text: f.text };
    if (isStr(f.file)) finding.file = f.file;
    if (typeof f.line === "number") finding.line = f.line;
    findings.push(finding);
  }
  return { spec, quality, verifyProves: v.verifyProves, findings };
}

/**
 * Critical findings, plus 1 for each of: spec fail, quality fail, verify does not prove. A task that lists no
 * criteria (`hasCriteria` false) has nothing for verify to prove, so verifyProves is ignored.
 */
function blockingCount(r: ReviewOutput, hasCriteria = true): number {
  return (
    r.findings.filter((f) => f.severity === "critical").length +
    (r.spec === "fail" ? 1 : 0) +
    (r.quality === "fail" ? 1 : 0) +
    (r.verifyProves || !hasCriteria ? 0 : 1)
  );
}

export function isBlocking(r: ReviewOutput, hasCriteria = true): boolean {
  return blockingCount(r, hasCriteria) > 0;
}

/** The test conflict as a human reads it at a stop, with the text of the criterion it names (AC-64). */
export function conflictText(c: TestConflict, criteria: string[]): string {
  // By id at the line start: a body that mentions the id does not match.
  const id = c.criterion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const text = criteria.find((t) => new RegExp(`^\\s*[-*]\\s*\\*\\*${id}:\\*\\*`).test(t));
  return [
    "The implementer reported TEST_CONFLICT and left the test alone.",
    `Test: ${c.test}`,
    `Criterion: ${c.criterion}`,
    ...(text ? [text] : []),
    `Reason: ${c.reason}`,
  ].join("\n");
}
