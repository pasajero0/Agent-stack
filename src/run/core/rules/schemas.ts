/** Hand-written validation of role outputs, and their types. Parsing into typed values is in schemas-parse.ts. Spec: docs/specs/v04/SPEC.md, "Role outputs". The JSON schemas are in role-schemas.ts. */
import { COMMIT_TYPES } from "./role-schemas.js";
import { cleanFindingText } from "./finding-text.js";
import {
  IMPLEMENT_STATUSES,
  NEW_THING_KINDS,
  SEVERITIES,
  SIZES,
  SPEC_VERDICTS,
  type ImplementStatus,
  type NewThingKind,
  type Severity,
  type Size,
  type SpecVerdict,
} from "../config/lists.js";
import type { ImplementBase } from "./listed-changes.js";
import type { Role, SpecOutput, SpecReviewFinding } from "../types/types.js";
import type { Complexity, Tier } from "../types/types-modules.js";
import { COMPLEXITIES, TIERS } from "../../../shared/routing-check.js";
import { isRecord } from "../../../utils/is-record.js";

export { roleSchemas, type CommitType, type RoleSchema } from "./role-schemas.js";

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

export interface ClarifyOutput {
  questions: { text: string; recommended: string }[];
  /** Always set; a missing `minor` reads as []. Text is one line each. */
  minor: { text: string; recommended: string }[];
  /** One line; left out when empty. */
  bigger?: string;
  size: Size;
  stage: { id: string; title: string };
  split?: { id: string; goal: string }[];
}

export type { SpecOutput, SpecReviewFinding };

/** One new thing of a task brief: where it goes and which list it extends ("none" when no list). taskplan1 Contract. */
interface BriefNewThing {
  kind: NewThingKind;
  name: string;
  folder: string;
  extends: string;
}

/** The task brief of a task run (taskplan1 Contract). Its shape is checked here; its content by checkBrief (brief.ts). */
export interface Brief {
  goal: string;
  tier: Tier;
  complexity: Complexity;
  files: string[];
  newThings: BriefNewThing[];
  verify: string;
}

export interface PlanOutput {
  summary: string;
  /** Checked as a valid plan by the plan step (parsePlan), not here. */
  tasks: unknown[];
  needsHumanDecision: string[];
  /** Task mode only, and required there (taskplan1 AC-7). */
  brief?: Brief;
}

/** The scout's output (scout1): its map entries, before the entry checks. */
export interface ScoutOutput {
  entries: { path: string; lines?: string; why: string }[];
}

export interface TestConflict {
  /** `file:test name`, or the verify command. */
  test: string;
  /** The AC id (or, in task mode, the description) the test contradicts. */
  criterion: string;
  reason: string;
}

/** A conflict comes exactly with TEST_CONFLICT (AC-64). */
export type ImplementOutput =
  | (ImplementBase & { status: Exclude<ImplementStatus, "TEST_CONFLICT">; conflict?: undefined })
  | (ImplementBase & { status: "TEST_CONFLICT"; conflict: TestConflict });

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

function pair(v: unknown, a: string, b: string): boolean {
  return isRecord(v) && isStr(v[a]) && isStr(v[b]);
}

function nonEmpty(v: unknown): boolean {
  return isStr(v) && v.trim() !== "";
}

const BRIEF_SHAPE =
  "brief must be {goal, tier S|M|L, complexity low|medium|high, files: string[], newThings: {kind, name, folder, extends}[], verify}";

function newThingOf(v: unknown): BriefNewThing | null {
  if (!isRecord(v) || !isStr(v.name) || !isStr(v.folder) || !isStr(v.extends)) return null;
  const kind = NEW_THING_KINDS.find((k) => k === v.kind);
  return kind === undefined ? null : { kind, name: v.name, folder: v.folder, extends: v.extends };
}

/** The typed brief when `v` has the Contract's shape (fields and enums), else the mismatch text. The content is checkBrief's. */
export function briefOf(v: unknown): Brief | string {
  if (!isRecord(v) || !isStr(v.goal) || !isStr(v.verify) || !Array.isArray(v.files) || !v.files.every(isStr)) return BRIEF_SHAPE;
  const tier = TIERS.find((t) => t === v.tier);
  const complexity = COMPLEXITIES.find((c) => c === v.complexity);
  if (tier === undefined || complexity === undefined || !Array.isArray(v.newThings)) return BRIEF_SHAPE;
  const newThings: BriefNewThing[] = [];
  for (const t of v.newThings) {
    const thing = newThingOf(t);
    if (thing === null) return `${BRIEF_SHAPE}; kind is one of ${NEW_THING_KINDS.join(", ")}`;
    newThings.push(thing);
  }
  return { goal: v.goal, tier, complexity, files: [...v.files], newThings, verify: v.verify };
}

function briefMismatch(v: unknown): string | null {
  const b = briefOf(v);
  return isStr(b) ? b : null;
}

function checkClarify(o: Obj): string | null {
  if (!Array.isArray(o.questions) || o.questions.length > 5 || !o.questions.every((q) => pair(q, "text", "recommended")))
    return "questions must be at most 5 of {text, recommended}";
  if (
    o.minor !== undefined &&
    (!Array.isArray(o.minor) ||
      o.minor.length > 10 ||
      !o.minor.every((m) => isRecord(m) && nonEmpty(m.text) && nonEmpty(m.recommended)))
  )
    return "minor must be at most 10 of {text, recommended}, both non-empty";
  if (o.bigger !== undefined && !isStr(o.bigger)) return "bigger must be a string";
  if (!oneOf(o.size, SIZES)) return "size must be task, story or epic";
  if (!pair(o.stage, "id", "title") || !isRecord(o.stage) || !nonEmpty(o.stage.id) || !nonEmpty(o.stage.title))
    return "stage must be {id, title}, both non-empty";
  if (o.split !== undefined && !(Array.isArray(o.split) && o.split.every((s) => pair(s, "id", "goal"))))
    return "split must be {id, goal}[]";
  if (o.size === "epic" && !(Array.isArray(o.split) && o.split.length > 0)) return "split is required for an epic";
  return null;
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

function checkEntry(e: unknown): boolean {
  return isRecord(e) && isStr(e.path) && isStr(e.why) && (e.lines === undefined || isStr(e.lines));
}

function checkScout(o: Obj): string | null {
  if (!Array.isArray(o.entries) || !o.entries.every(checkEntry)) return "entries must be {path, lines?, why}[]";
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

function checkSpecFinding(f: unknown): string | null {
  if (!isRecord(f)) return "each finding must be an object";
  if (!oneOf(f.severity, SEVERITIES)) return "finding severity must be critical, warning or suggestion";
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
  if (!isRecord(value)) return "output must be an object";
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
      if (!isStrArray(value.needsHumanDecision)) return "needsHumanDecision must be a string array";
      // The mode rules (task mode requires brief, story mode refuses it) are parsePlanOut's.
      return value.brief === undefined ? null : briefMismatch(value.brief);
    case "scout":
      return checkScout(value);
    case "implement":
      return checkImplement(value);
    case "review":
      return checkReview(value);
  }
}

/**
 * Critical findings, plus 1 for each of: spec fail, quality fail, verify does not prove. A task that lists no
 * criteria (`hasCriteria` false) has nothing for verify to prove, so verifyProves is ignored.
 */
export function blockingCount(r: ReviewOutput, hasCriteria = true): number {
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
