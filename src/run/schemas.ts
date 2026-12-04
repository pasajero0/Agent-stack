/** Hand-written validation and typed parsing of role outputs. Spec: docs/specs/v04/SPEC.md, "Role outputs". The JSON schemas are in role-schemas.ts. */
import { COMMIT_TYPES, type CommitType } from "./role-schemas.js";
import { cleanFindingText } from "./engine/spec-findings.js";
import type { Role } from "./types.js";

export { roleSchemas, type CommitType, type RoleSchema } from "./role-schemas.js";

export interface Finding {
  severity: "critical" | "warning" | "suggestion";
  text: string;
  file?: string;
  line?: number;
}

export interface ReviewOutput {
  spec: "pass" | "fail" | "unclear";
  quality: "pass" | "fail";
  verifyProves: boolean;
  findings: Finding[];
}

export interface ClarifyOutput {
  questions: { text: string; recommended: string }[];
  /** Always set; a missing `minor` reads as []. Text is one line each. */
  minor: { text: string; recommended: string }[];
  /** One line; left out when empty. */
  bigger?: string;
  size: "task" | "story" | "epic";
  stage: { id: string; title: string };
  split?: { id: string; goal: string }[];
}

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

export interface PlanOutput {
  summary: string;
  /** Checked as a valid plan by the plan step (parsePlan), not here. */
  tasks: unknown[];
  needsHumanDecision: string[];
}

/** The scout's output (scout1): its map entries, before the entry checks. */
export interface ScoutOutput {
  entries: { path: string; lines?: string; why: string }[];
}

export interface TestConflict {
  /** `file:test name`, or the verify command. */
  test: string;
  /** The AC id (or, in quick mode, the description) the test contradicts. */
  criterion: string;
  reason: string;
}

/** Q1: a change to an existing test that the task orders; the test (`file:test name`) and the reason. */
export interface ListedChange {
  test: string;
  reason: string;
}

interface ImplementBase {
  /** Q1: each change to an existing test that the task's text or criterion orders. */
  testChanges?: ListedChange[];
  report: string;
  commit: { type: CommitType; subject: string };
  needsHumanDecision: string[];
}

/** A conflict comes exactly with TEST_CONFLICT (AC-64). */
export type ImplementOutput =
  | (ImplementBase & { status: "DONE" | "BLOCKED"; conflict?: undefined })
  | (ImplementBase & { status: "TEST_CONFLICT"; conflict: TestConflict });

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isStr(v: unknown): v is string {
  return typeof v === "string";
}

function isStrArray(v: unknown): boolean {
  return Array.isArray(v) && v.every(isStr);
}

function oneOf(v: unknown, allowed: string[]): boolean {
  return isStr(v) && allowed.includes(v);
}

function checkFinding(f: unknown): boolean {
  if (!isObj(f)) return false;
  return (
    oneOf(f.severity, ["critical", "warning", "suggestion"]) &&
    isStr(f.text) &&
    (f.file === undefined || isStr(f.file)) &&
    (f.line === undefined || typeof f.line === "number")
  );
}

function pair(v: unknown, a: string, b: string): boolean {
  return isObj(v) && isStr(v[a]) && isStr(v[b]);
}

function nonEmpty(v: unknown): boolean {
  return isStr(v) && v.trim() !== "";
}

function checkClarify(o: Obj): string | null {
  if (!Array.isArray(o.questions) || o.questions.length > 5 || !o.questions.every((q) => pair(q, "text", "recommended")))
    return "questions must be at most 5 of {text, recommended}";
  if (
    o.minor !== undefined &&
    (!Array.isArray(o.minor) ||
      o.minor.length > 10 ||
      !o.minor.every((m) => isObj(m) && nonEmpty(m.text) && nonEmpty(m.recommended)))
  )
    return "minor must be at most 10 of {text, recommended}, both non-empty";
  if (o.bigger !== undefined && !isStr(o.bigger)) return "bigger must be a string";
  if (!oneOf(o.size, ["task", "story", "epic"])) return "size must be task, story or epic";
  if (!pair(o.stage, "id", "title") || !isObj(o.stage) || !nonEmpty(o.stage.id) || !nonEmpty(o.stage.title))
    return "stage must be {id, title}, both non-empty";
  if (o.split !== undefined && !(Array.isArray(o.split) && o.split.every((s) => pair(s, "id", "goal"))))
    return "split must be {id, goal}[]";
  if (o.size === "epic" && !(Array.isArray(o.split) && o.split.length > 0)) return "split is required for an epic";
  return null;
}

function isConflict(v: unknown): v is TestConflict {
  return isObj(v) && nonEmpty(v.test) && nonEmpty(v.criterion) && nonEmpty(v.reason);
}

function checkImplement(o: Obj): string | null {
  if (!oneOf(o.status, ["DONE", "BLOCKED", "TEST_CONFLICT"])) return "status must be DONE, BLOCKED or TEST_CONFLICT";
  if (o.status === "TEST_CONFLICT" && !isConflict(o.conflict))
    return "TEST_CONFLICT needs conflict: {test, criterion, reason}, all non-empty";
  if (o.status !== "TEST_CONFLICT" && o.conflict !== undefined) return "conflict goes only with TEST_CONFLICT";
  if (!isStr(o.report)) return "report must be a string";
  if (!isObj(o.commit) || !oneOf(o.commit.type, COMMIT_TYPES) || !nonEmpty(o.commit.subject))
    return "commit must be {type, subject} with a known type and a non-empty subject";
  if (!isStrArray(o.needsHumanDecision)) return "needsHumanDecision must be a string array";
  return null;
}

function checkEntry(e: unknown): boolean {
  return isObj(e) && isStr(e.path) && isStr(e.why) && (e.lines === undefined || isStr(e.lines));
}

function checkScout(o: Obj): string | null {
  if (!Array.isArray(o.entries) || !o.entries.every(checkEntry)) return "entries must be {path, lines?, why}[]";
  return null;
}

function checkReview(o: Obj): string | null {
  if (!oneOf(o.spec, ["pass", "fail", "unclear"])) return "spec must be pass, fail or unclear";
  if (!oneOf(o.quality, ["pass", "fail"])) return "quality must be pass or fail";
  if (typeof o.verifyProves !== "boolean") return "verifyProves must be a boolean";
  if (!Array.isArray(o.findings) || !o.findings.every(checkFinding))
    return "findings must be {severity, text, file?, line?}[]";
  return null;
}

function checkSpecFinding(f: unknown): string | null {
  if (!isObj(f)) return "each finding must be an object";
  if (!oneOf(f.severity, ["critical", "warning", "suggestion"])) return "finding severity must be critical, warning or suggestion";
  if (!oneOf(f.status, ["open", "closed"])) return "finding status must be open or closed";
  if (!isStr(f.section)) return "finding section must be a string";
  if (!isStr(f.line)) return "finding line must be a string";
  if (!isStr(f.text) || cleanFindingText(f.text) === "") return "finding text must be a non-empty string";
  return null;
}

function checkSpecReview(o: Obj): string | null {
  const n = o.fullPasses;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 3) return "fullPasses must be an integer from 0 to 3";
  if (!Array.isArray(o.findings)) return "findings must be an array";
  for (const f of o.findings) {
    const err = checkSpecFinding(f);
    if (err !== null) return err;
  }
  if (!isStr(o.excerpts)) return "excerpts must be a string";
  if (o.findings.length > 0 && n === 0) return "findings need fullPasses of at least 1";
  return null;
}

/** Returns null when `value` matches the role's schema, else a short description of the first mismatch. */
export function validateOutput(role: Role, value: unknown): string | null {
  if (!isObj(value)) return "output must be an object";
  switch (role) {
    case "clarify":
      return checkClarify(value);
    case "spec":
      if (!isStr(value.specPath)) return "specPath must be a string";
      if (!isStr(value.summary)) return "summary must be a string";
      if (!isStrArray(value.needsHumanDecision)) return "needsHumanDecision must be a string array";
      return checkSpecReview(value);
    case "plan":
      if (!isStr(value.summary)) return "summary must be a string";
      if (!Array.isArray(value.tasks)) return "tasks must be an array";
      return isStrArray(value.needsHumanDecision) ? null : "needsHumanDecision must be a string array";
    case "scout":
      return checkScout(value);
    case "implement":
      return checkImplement(value);
    case "review":
      return checkReview(value);
  }
}

/** Critical findings, plus 1 for each of: spec fail, quality fail, verify does not prove. */
export function blockingCount(r: ReviewOutput): number {
  return (
    r.findings.filter((f) => f.severity === "critical").length +
    (r.spec === "fail" ? 1 : 0) +
    (r.quality === "fail" ? 1 : 0) +
    (r.verifyProves ? 0 : 1)
  );
}

export function isBlocking(r: ReviewOutput): boolean {
  return blockingCount(r) > 0;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter(isStr) : [];
}

function oneLine(s: string): string {
  return s.replace(/\s+/gu, " ").trim();
}

function sizeOf(v: unknown): ClarifyOutput["size"] | null {
  return v === "task" || v === "story" || v === "epic" ? v : null;
}

function commitTypeOf(v: unknown): CommitType | null {
  return COMMIT_TYPES.find((t) => t === v) ?? null;
}

/** Validates against the clarify schema, then returns the typed value; else the mismatch text. */
export function parseClarify(v: unknown): ClarifyOutput | string {
  const err = validateOutput("clarify", v);
  if (err !== null) return err;
  if (!isObj(v) || !isObj(v.stage)) return "output must be an object";
  const size = sizeOf(v.size);
  if (size === null || !isStr(v.stage.id) || !isStr(v.stage.title)) return "size must be task, story or epic";
  const questions: ClarifyOutput["questions"] = [];
  for (const q of Array.isArray(v.questions) ? v.questions : []) {
    if (isObj(q) && isStr(q.text) && isStr(q.recommended)) questions.push({ text: q.text, recommended: q.recommended });
  }
  const minor: ClarifyOutput["minor"] = [];
  for (const m of Array.isArray(v.minor) ? v.minor : []) {
    if (isObj(m) && isStr(m.text) && isStr(m.recommended))
      minor.push({ text: oneLine(m.text), recommended: oneLine(m.recommended) });
  }
  const out: ClarifyOutput = { questions, minor, size, stage: { id: v.stage.id, title: v.stage.title } };
  if (isStr(v.bigger) && oneLine(v.bigger) !== "") out.bigger = oneLine(v.bigger);
  if (Array.isArray(v.split)) {
    out.split = [];
    for (const s of v.split) if (isObj(s) && isStr(s.id) && isStr(s.goal)) out.split.push({ id: s.id, goal: s.goal });
  }
  return out;
}

export function parseSpecOut(v: unknown): SpecOutput | string {
  const err = validateOutput("spec", v);
  if (err !== null) return err;
  if (!isObj(v) || !isStr(v.specPath) || !isStr(v.summary) || typeof v.fullPasses !== "number" || !isStr(v.excerpts))
    return "output must be an object";
  const findings: SpecReviewFinding[] = [];
  for (const f of Array.isArray(v.findings) ? v.findings : []) {
    if (!isObj(f) || !isStr(f.section) || !isStr(f.line) || !isStr(f.text)) continue;
    const severity = severityOf(f.severity);
    if (severity === null || (f.status !== "open" && f.status !== "closed")) continue;
    findings.push({ severity, status: f.status, section: f.section, line: f.line, text: f.text });
  }
  return {
    specPath: v.specPath,
    summary: v.summary,
    needsHumanDecision: strings(v.needsHumanDecision),
    fullPasses: v.fullPasses,
    findings,
    excerpts: v.excerpts,
  };
}

/** Validates against the scout schema (scout1), then returns the typed entries; else the mismatch text. */
export function parseScout(v: unknown): ScoutOutput | string {
  const err = validateOutput("scout", v);
  if (err !== null) return err;
  if (!isObj(v) || !Array.isArray(v.entries)) return "output must be an object";
  const entries: ScoutOutput["entries"] = [];
  for (const e of v.entries) {
    if (!isObj(e) || !isStr(e.path) || !isStr(e.why)) return "entries must be {path, lines?, why}[]";
    entries.push(isStr(e.lines) ? { path: e.path, lines: e.lines, why: e.why } : { path: e.path, why: e.why });
  }
  return { entries };
}

export function parsePlanOut(v: unknown): PlanOutput | string {
  const err = validateOutput("plan", v);
  if (err !== null) return err;
  if (!isObj(v) || !isStr(v.summary) || !Array.isArray(v.tasks)) return "output must be an object";
  return { summary: v.summary, tasks: v.tasks, needsHumanDecision: strings(v.needsHumanDecision) };
}

export function parseImplement(v: unknown): ImplementOutput | string {
  const err = validateOutput("implement", v);
  if (err !== null) return err;
  if (!isObj(v) || !isObj(v.commit) || !isStr(v.report) || !isStr(v.commit.subject)) return "output must be an object";
  const type = commitTypeOf(v.commit.type);
  if (type === null) return "commit must be {type, subject} with a known type";
  const listed: ListedChange[] = [];
  for (const c of Array.isArray(v.testChanges) ? v.testChanges : []) {
    if (!isObj(c) || !isStr(c.test) || !isStr(c.reason) || c.test.trim() === "" || c.reason.trim() === "") return "testChanges must be {test, reason}[], both non-empty";
    listed.push({ test: c.test, reason: c.reason });
  }
  const base: ImplementBase = { ...(listed.length > 0 ? { testChanges: listed } : {}), report: v.report, commit: { type, subject: v.commit.subject }, needsHumanDecision: strings(v.needsHumanDecision) };
  if (v.status === "TEST_CONFLICT") {
    if (!isConflict(v.conflict)) return "TEST_CONFLICT needs conflict: {test, criterion, reason}, all non-empty";
    return { ...base, status: "TEST_CONFLICT", conflict: { test: v.conflict.test, criterion: v.conflict.criterion, reason: v.conflict.reason } };
  }
  if (v.status === "DONE" || v.status === "BLOCKED") return { ...base, status: v.status };
  return "status must be DONE, BLOCKED or TEST_CONFLICT";
}

function severityOf(v: unknown): Finding["severity"] | null {
  return v === "critical" || v === "warning" || v === "suggestion" ? v : null;
}

export function parseReview(v: unknown): ReviewOutput | string {
  const err = validateOutput("review", v);
  if (err !== null) return err;
  if (!isObj(v) || typeof v.verifyProves !== "boolean") return "output must be an object";
  const spec = v.spec === "pass" || v.spec === "fail" || v.spec === "unclear" ? v.spec : null;
  const quality = v.quality === "pass" || v.quality === "fail" ? v.quality : null;
  if (spec === null || quality === null) return "spec or quality is invalid";
  const findings: Finding[] = [];
  for (const f of Array.isArray(v.findings) ? v.findings : []) {
    if (!isObj(f) || !isStr(f.text)) continue;
    const severity = severityOf(f.severity);
    if (severity === null) continue;
    const finding: Finding = { severity, text: f.text };
    if (isStr(f.file)) finding.file = f.file;
    if (typeof f.line === "number") finding.line = f.line;
    findings.push(finding);
  }
  return { spec, quality, verifyProves: v.verifyProves, findings };
}
