/**
 * The JSON schemas of the answers of a role that writes and a role that reads (for `--json-schema`), and the
 * hand-written validation against them. Parsing into typed values is in answer-parse.ts.
 */
import { isRecord } from "../utils/is-record.js";

/** The severities of a finding. */
export const SEVERITIES = ["critical", "warning", "suggestion"] as const;
/** The statuses of an implement output. */
const IMPLEMENT_STATUSES = ["DONE", "BLOCKED", "TEST_CONFLICT"] as const;
/** The verdicts of a review on the spec. */
export const SPEC_VERDICTS = ["pass", "fail", "unclear"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type ImplementStatus = (typeof IMPLEMENT_STATUSES)[number];
export type SpecVerdict = (typeof SPEC_VERDICTS)[number];

/** The kinds of answer: a writer answers `implement`, a reader `review`. */
export type AnswerRole = "implement" | "review";

interface RoleSchema {
  type: "object";
  required: string[];
  properties: Record<string, unknown>;
}

export type CommitType = "feat" | "fix" | "refactor" | "test" | "docs" | "chore" | "perf";

export const COMMIT_TYPES: CommitType[] = ["feat", "fix", "refactor", "test", "docs", "chore", "perf"];

const strArray = { type: "array", items: { type: "string" } };

export const roleSchemas: Record<AnswerRole, RoleSchema> = {
  implement: {
    type: "object",
    required: ["status", "report", "commit", "needsHumanDecision"],
    properties: {
      status: { enum: [...IMPLEMENT_STATUSES] },
      // AC-64: required with TEST_CONFLICT and only then (checked by hand, in checkImplement).
      conflict: {
        type: "object",
        description: "Only with TEST_CONFLICT: the existing test or verify that contradicts a criterion.",
        required: ["test", "criterion", "reason"],
        properties: { test: { type: "string" }, criterion: { type: "string" }, reason: { type: "string" } },
      },
      testChanges: {
        type: "array",
        description: "Each change to an existing test that the task's text or criterion orders: the test and the reason.",
        items: {
          type: "object",
          required: ["test", "reason"],
          properties: { test: { type: "string" }, reason: { type: "string" } },
        },
      },
      report: { type: "string" },
      commit: {
        type: "object",
        required: ["type", "subject"],
        properties: { type: { enum: COMMIT_TYPES }, subject: { type: "string", minLength: 1 } },
      },
      needsHumanDecision: strArray,
    },
  },
  review: {
    type: "object",
    required: ["spec", "quality", "verifyProves", "findings"],
    properties: {
      spec: { enum: [...SPEC_VERDICTS] },
      quality: { enum: ["pass", "fail"] },
      verifyProves: { type: "boolean" },
      findings: {
        type: "array",
        items: {
          type: "object",
          required: ["severity", "text"],
          properties: {
            severity: { enum: [...SEVERITIES] },
            text: { type: "string" },
            file: { type: "string" },
            line: { type: "number" },
          },
        },
      },
    },
  },
};

export interface TestConflict {
  /** `file:test name`, or the verify command. */
  test: string;
  /** The AC id (or, in task mode, the description) the test contradicts. */
  criterion: string;
  reason: string;
}

type Obj = Record<string, unknown>;

export function isStr(v: unknown): v is string {
  return typeof v === "string";
}

function isStrArray(v: unknown): boolean {
  return Array.isArray(v) && v.every(isStr);
}

function oneOf(v: unknown, allowed: readonly string[]): boolean {
  return isStr(v) && allowed.includes(v);
}

function checkFinding(f: unknown): boolean {
  if (!isRecord(f)) return false;
  return (
    oneOf(f.severity, SEVERITIES) &&
    isStr(f.text) &&
    (f.file === undefined || isStr(f.file)) &&
    (f.line === undefined || typeof f.line === "number")
  );
}

function nonEmpty(v: unknown): boolean {
  return isStr(v) && v.trim() !== "";
}

export function isConflict(v: unknown): v is TestConflict {
  return isRecord(v) && nonEmpty(v.test) && nonEmpty(v.criterion) && nonEmpty(v.reason);
}

function checkImplement(o: Obj): string | null {
  if (!oneOf(o.status, IMPLEMENT_STATUSES)) return "status must be DONE, BLOCKED or TEST_CONFLICT";
  if (o.status === "TEST_CONFLICT" && !isConflict(o.conflict))
    return "TEST_CONFLICT needs conflict: {test, criterion, reason}, all non-empty";
  if (o.status !== "TEST_CONFLICT" && o.conflict !== undefined) return "conflict goes only with TEST_CONFLICT";
  if (!isStr(o.report)) return "report must be a string";
  if (!isRecord(o.commit) || !oneOf(o.commit.type, COMMIT_TYPES) || !nonEmpty(o.commit.subject))
    return "commit must be {type, subject} with a known type and a non-empty subject";
  if (!isStrArray(o.needsHumanDecision)) return "needsHumanDecision must be a string array";
  return null;
}

function checkReview(o: Obj): string | null {
  if (!oneOf(o.spec, SPEC_VERDICTS)) return "spec must be pass, fail or unclear";
  if (!oneOf(o.quality, ["pass", "fail"])) return "quality must be pass or fail";
  if (typeof o.verifyProves !== "boolean") return "verifyProves must be a boolean";
  if (!Array.isArray(o.findings) || !o.findings.every(checkFinding))
    return "findings must be {severity, text, file?, line?}[]";
  return null;
}

/** Returns null when `value` matches the role's schema, else a short description of the first mismatch. */
export function validateOutput(role: AnswerRole, value: unknown): string | null {
  if (!isRecord(value)) return "output must be an object";
  switch (role) {
    case "implement":
      return checkImplement(value);
    case "review":
      return checkReview(value);
  }
}
