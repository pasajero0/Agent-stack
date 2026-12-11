/** Typed parsing of role outputs: each `parse*` validates with `validateOutput` (schemas.ts), then returns the typed value or the mismatch text. */
import { COMMIT_TYPES, type CommitType } from "./role-schemas.js";
import { SIZES } from "../config/lists.js";
import { plansStory } from "../config/modes.js";
import { listedField, type ImplementBase } from "./listed-changes.js";
import { isRecord } from "../../../utils/is-record.js";
import type { Mode } from "../types/types.js";
import {
  briefOf,
  isConflict,
  isStr,
  validateOutput,
  type ClarifyOutput,
  type Finding,
  type ImplementOutput,
  type PlanOutput,
  type ReviewOutput,
  type ScoutOutput,
  type SpecOutput,
  type SpecReviewFinding,
} from "./schemas.js";

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter(isStr) : [];
}

function oneLine(s: string): string {
  return s.replace(/\s+/gu, " ").trim();
}

function sizeOf(v: unknown): ClarifyOutput["size"] | null {
  return SIZES.find((s) => s === v) ?? null;
}

function commitTypeOf(v: unknown): CommitType | null {
  return COMMIT_TYPES.find((t) => t === v) ?? null;
}

/** Validates against the clarify schema, then returns the typed value; else the mismatch text. */
export function parseClarify(v: unknown): ClarifyOutput | string {
  const err = validateOutput("clarify", v);
  if (err !== null) return err;
  if (!isRecord(v) || !isRecord(v.stage)) return "output must be an object";
  const size = sizeOf(v.size);
  if (size === null || !isStr(v.stage.id) || !isStr(v.stage.title)) return "size must be task, story or epic";
  const questions: ClarifyOutput["questions"] = [];
  for (const q of Array.isArray(v.questions) ? v.questions : []) {
    if (isRecord(q) && isStr(q.text) && isStr(q.recommended)) questions.push({ text: q.text, recommended: q.recommended });
  }
  const minor: ClarifyOutput["minor"] = [];
  for (const m of Array.isArray(v.minor) ? v.minor : []) {
    if (isRecord(m) && isStr(m.text) && isStr(m.recommended))
      minor.push({ text: oneLine(m.text), recommended: oneLine(m.recommended) });
  }
  const out: ClarifyOutput = { questions, minor, size, stage: { id: v.stage.id, title: v.stage.title } };
  if (isStr(v.bigger) && oneLine(v.bigger) !== "") out.bigger = oneLine(v.bigger);
  if (Array.isArray(v.split)) {
    out.split = [];
    for (const s of v.split) if (isRecord(s) && isStr(s.id) && isStr(s.goal)) out.split.push({ id: s.id, goal: s.goal });
  }
  return out;
}

export function parseSpecOut(v: unknown): SpecOutput | string {
  const err = validateOutput("spec", v);
  if (err !== null) return err;
  if (!isRecord(v) || !isStr(v.specPath) || !isStr(v.summary) || typeof v.fullPasses !== "number" || !isStr(v.excerpts))
    return "output must be an object";
  const findings: SpecReviewFinding[] = [];
  for (const f of Array.isArray(v.findings) ? v.findings : []) {
    if (!isRecord(f) || !isStr(f.section) || !isStr(f.line) || !isStr(f.text)) continue;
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
  if (!isRecord(v) || !Array.isArray(v.entries)) return "output must be an object";
  const entries: ScoutOutput["entries"] = [];
  for (const e of v.entries) {
    if (!isRecord(e) || !isStr(e.path) || !isStr(e.why)) return "entries must be {path, lines?, why}[]";
    entries.push(isStr(e.lines) ? { path: e.path, lines: e.lines, why: e.why } : { path: e.path, why: e.why });
  }
  return { entries };
}

/**
 * Validates against the plan schema, then applies the mode (taskplan1 AC-7): task mode requires `brief` and an empty
 * `tasks`; story and plan mode refuse `brief`. The brief's content is checked by checkBrief (brief.ts), not here.
 */
export function parsePlanOut(v: unknown, mode: Mode = "story"): PlanOutput | string {
  const err = validateOutput("plan", v);
  if (err !== null) return err;
  if (!isRecord(v) || !isStr(v.summary) || !Array.isArray(v.tasks)) return "output must be an object";
  const out: PlanOutput = { summary: v.summary, tasks: v.tasks, needsHumanDecision: strings(v.needsHumanDecision) };
  if (plansStory(mode)) return v.brief === undefined ? out : "brief is for a task run only; leave it out";
  if (v.tasks.length > 0) return "tasks must be [] in a task run; put the plan in brief";
  if (v.brief === undefined) return "brief is required in a task run";
  const brief = briefOf(v.brief);
  return isStr(brief) ? brief : { ...out, brief };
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

function severityOf(v: unknown): Finding["severity"] | null {
  return v === "critical" || v === "warning" || v === "suggestion" ? v : null;
}

export function parseReview(v: unknown): ReviewOutput | string {
  const err = validateOutput("review", v);
  if (err !== null) return err;
  if (!isRecord(v) || typeof v.verifyProves !== "boolean") return "output must be an object";
  const spec = v.spec === "pass" || v.spec === "fail" || v.spec === "unclear" ? v.spec : null;
  const quality = v.quality === "pass" || v.quality === "fail" ? v.quality : null;
  if (spec === null || quality === null) return "spec or quality is invalid";
  const findings: Finding[] = [];
  for (const f of Array.isArray(v.findings) ? v.findings : []) {
    if (!isRecord(f) || !isStr(f.text)) continue;
    const severity = severityOf(f.severity);
    if (severity === null) continue;
    const finding: Finding = { severity, text: f.text };
    if (isStr(f.file)) finding.file = f.file;
    if (typeof f.line === "number") finding.line = f.line;
    findings.push(finding);
  }
  return { spec, quality, verifyProves: v.verifyProves, findings };
}
