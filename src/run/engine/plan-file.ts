/**
 * The stage's plan file (`subtasks.json`) and spec as the driver reads them. Spec: docs/specs/v04/SPEC.md, Terms "Valid plan",
 * "Criterion text", "Risk words"; AC-12, AC-13, AC-45.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { isRecord } from "../../utils/is-record.js";
import { RunError } from "../errors.js";
import { git } from "../git.js";
import { plansStory } from "../modes.js";
import { isReservedId } from "../task-ids.js";
import { criterionText } from "../prompts.js";
import type { RunFile } from "../types.js";
import type { RunConfig } from "../types-modules.js";
import { commandName } from "./command.js";
import type { Complexity, Tier } from "./context.js";

/** One sub-task of a story's plan: one entry of the plan file. */
export interface PlanSubtask {
  id: string;
  ac: string[];
  tier: Tier;
  complexity: Complexity;
  /** Tier L only: why the sub-task is not split (at most 80 characters, trimmed). */
  splitReason?: string;
  desc: string;
  verify: string;
}

export const stageTmp = (stage: string): string => `.claude/tmp/${stage}`;
/** The name of a story's plan file in the stage's tmp folder. */
export const PLAN_FILE = "subtasks.json";
/** The name until 0.6.9 (ADR 0015): read when the stage has no PLAN_FILE, and never renamed. */
const OLD_PLAN_FILE = "tasks.json";
/** Where a new plan is written. */
export const newPlanPath = (dir: string, stage: string): string => join(dir, stageTmp(stage), PLAN_FILE);
/** The stage's plan on disk: PLAN_FILE, else the old file; with neither, the path of PLAN_FILE. */
export function planPath(dir: string, stage: string): string {
  const file = newPlanPath(dir, stage);
  const old = join(dir, stageTmp(stage), OLD_PLAN_FILE);
  return !existsSync(file) && existsSync(old) ? old : file;
}
/** The file name a text for the human or a role uses: that of planPath; with no stage, PLAN_FILE. */
export const planName = (dir: string, stage: string | null): string => (stage === null ? PLAN_FILE : basename(planPath(dir, stage)));
/** Removes both plan files, so an old one never comes back in place of a deleted plan. */
export function removePlanFiles(dir: string, stage: string): void {
  for (const name of [PLAN_FILE, OLD_PLAN_FILE]) rmSync(join(dir, stageTmp(stage), name), { force: true });
}
export const specPath = (cfg: RunConfig, stage: string): string => `${cfg.specsDir}/${stage}/SPEC.md`;

const TIERS: readonly Tier[] = ["S", "M", "L"];
const COMPLEXITIES: readonly Complexity[] = ["low", "medium", "high"];

const nonEmptyStr = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** Criterion ids of a spec: every `- **AC-n:**` line, in order. */
export function specAcIds(specMd: string): string[] {
  const ids: string[] = [];
  for (const m of specMd.matchAll(/^\s*[-*]\s*\*\*(AC-\d+):\*\*/gm)) {
    const id = m[1];
    if (id !== undefined && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * AC-65: what makes a verify unable to fail, with the name the error shows. Whole words only, so a test name
 * like `-t "true value"` is not one. Deterministic, no model.
 */
const NEVER_FAILS: readonly [RegExp, string][] = [
  [/\|\|\s*true\b/, "|| true"],
  [/\|\|\s*:(?=$|[\s;&|)])/, "|| :"],
  [/\|\|\s*echo\b/, "|| echo"],
  [/\|\|\s*exit\s+0\b/, "|| exit 0"],
  [/;\s*true\b/, "; true"],
  [/;\s*exit\s+0\b/, "; exit 0"],
  [/\bset\s+\+[A-Za-z]*e/, "set +e"],
  [/\bset\s+\+o\s+errexit\b/, "set +o errexit"],
  [/\|\s*tee\b/, "| tee"],
  [/\|\s*cat\b/, "| cat"],
  // After other lines only: a verify that is just `true` is a docs-only task's.
  [/\n\s*true\s*$/, "a last line true"],
  [/\n\s*exit\s+0\s*$/, "a last line exit 0"],
];

/** The names of the patterns, for the `/plan` skill's own list and its test (one source, 0.4.5). */
export const NEVER_FAILS_NAMES: readonly string[] = NEVER_FAILS.map(([, name]) => name);

/** The pattern that keeps `verify` from failing, or null. */
export function neverFails(verify: string): string | null {
  return NEVER_FAILS.find(([re]) => re.test(verify))?.[1] ?? null;
}

/** One task of the plan, or why it is not valid. A verify that cannot fail is checked in a new plan only. */
function parseTask(v: unknown, i: number, seen: Set<string>, fresh: boolean): PlanSubtask | string {
  const at = `tasks[${i}]`;
  if (!isRecord(v)) return `${at} is not an object`;
  if (!nonEmptyStr(v.id)) return `${at} has no id`;
  const id = v.id;
  // The id goes into `.claude/bin/verify <id>` as one shell word.
  if (!/^[A-Za-z0-9._-]+$/.test(id)) return `task id ${JSON.stringify(id)} may hold only letters, digits, ".", "_" and "-"`;
  if (isReservedId(id)) return `task id ${id} is reserved (task-1, fix-<number>, Q1 and F<number> are the driver's)`;
  if (seen.has(id)) return `task id ${id} is used twice`;
  seen.add(id);
  // Q1: a task that only changes documents has an empty ac; its verify checks the text.
  if (!Array.isArray(v.ac) || !v.ac.every(nonEmptyStr)) return `task ${id} needs an ac array (empty only for a documents-only task)`;
  const tier = TIERS.find((t) => t === v.tier);
  if (tier === undefined) return `task ${id} needs a tier of S, M or L`;
  // effort1 AC-15: never a default complexity, also in an approved plan (one written by 0.4.7 is refused).
  const complexity = COMPLEXITIES.find((c) => c === v.complexity);
  if (complexity === undefined) return `task ${id} needs a complexity of low, medium or high`;
  let splitReason: string | undefined;
  if (tier === "L") {
    const reason = typeof v.splitReason === "string" ? v.splitReason.trim() : "";
    if (reason === "") return `task ${id} is tier L and needs a splitReason: why it is not split`;
    if (reason.length > 80) return `task ${id}: splitReason must be at most 80 characters`;
    splitReason = reason;
  }
  if (!nonEmptyStr(v.verify)) return `task ${id} needs a non-empty verify`;
  const never = fresh ? neverFails(v.verify) : null;
  if (never !== null) return `task ${id}: verify cannot fail (${never}); remove it`;
  if (v.passes !== false) return `task ${id} must have passes: false`;
  const task: PlanSubtask = { id, ac: v.ac, tier, complexity, desc: typeof v.desc === "string" ? v.desc : "", verify: v.verify };
  if (splitReason !== undefined) task.splitReason = splitReason;
  return task;
}

/**
 * The valid plan in `text` against the spec's criteria, or why it is not one. With `fresh` false (an approved
 * plan) the `passes` flags verify has written since are accepted, and the verify commands are not re-checked:
 * a run in progress is not stopped by a rule newer than its plan (AC-65).
 */
export function parsePlan(text: string, specMd: string, fresh = true): PlanSubtask[] | string {
  const tasks = parseTasks(text, fresh);
  if (typeof tasks === "string") return tasks;
  const covered = new Set(tasks.flatMap((t) => t.ac));
  const missing = specAcIds(specMd).filter((id) => !covered.has(id));
  if (missing.length > 0) return `no task covers ${missing.join(", ")} of the spec`;
  return tasks;
}

/** The rules of parsePlan apart from the coverage of the spec: the new sub-tasks of a replan (replan1 Contract). */
export function parseTasks(text: string, fresh = true): PlanSubtask[] | string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return `the plan is not JSON: ${e instanceof Error ? e.message : String(e)}`;
  }
  if (!isRecord(raw) || !Array.isArray(raw.tasks) || raw.tasks.length === 0) return "the plan needs a non-empty tasks array";
  const seen = new Set<string>();
  const tasks: PlanSubtask[] = [];
  for (const [i, v] of raw.tasks.entries()) {
    const t = parseTask(fresh || !isRecord(v) ? v : { ...v, passes: false }, i, seen, fresh);
    if (typeof t === "string") return t;
    tasks.push(t);
  }
  return tasks;
}

export function readSpec(dir: string, cfg: RunConfig, stage: string): string {
  const file = join(dir, specPath(cfg, stage));
  if (!existsSync(file)) throw new RunError(`The spec ${specPath(cfg, stage)} is missing on this branch; the plan cannot be read.`, 1);
  return readFileSync(file, "utf8");
}

/**
 * The spec a plan read checks against (defer1 Contract "The plan is checked against the approved spec"): the
 * `specApproved` blob when there is one, so a spec edit not yet approved does not stop the run; else the file.
 */
export function planSpec(dir: string, cfg: RunConfig, stage: string, approved: string | null): string {
  if (approved !== null) {
    const r = git(dir, ["cat-file", "blob", approved]);
    if (r.ok) return r.stdout;
  }
  return readSpec(dir, cfg, stage);
}

/** effort1 AC-15: what the human does about a missing complexity or splitReason, or null for any other problem. */
function fixByHand(problem: string): string | null {
  if (/^task \S+ needs a complexity of /.test(problem)) return 'Add "complexity" to each task by hand';
  if (/^task \S+ is tier L and needs a splitReason: /.test(problem)) return 'Add "splitReason" to that task by hand';
  if (/^task \S+: splitReason must be at most 80 characters$/.test(problem)) return "Shorten it by hand";
  return null;
}

/**
 * The approved plan as it is on disk now (verify may have set `passes`); a broken one is exit 1. A missing
 * complexity or splitReason names the fix and the cancel command of run `runId` (effort1 AC-15). With `approved`
 * (the run's `specApproved`) the plan is checked against that blob, not the working tree (defer1 AC-11).
 */
export function readPlan(dir: string, cfg: RunConfig, stage: string, runId: string, approved: string | null = null): PlanSubtask[] {
  const file = planPath(dir, stage);
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const r = text === "" ? `${PLAN_FILE} is missing` : parsePlan(text, planSpec(dir, cfg, stage, approved), false);
  if (typeof r === "string") {
    const fix = fixByHand(r);
    const end = fix === null ? "Restore it, or cancel the run." : `${fix}, or cancel the run: ${commandName()} run --cancel ${runId}.`;
    throw new RunError(`${stageTmp(stage)}/${basename(file)} is no longer a valid plan: ${r}. ${end}`, 1);
  }
  return r;
}

/** Story-mode steps that run before or at plan: on resume there is no approved plan to check (effort1 AC-15). */
const BEFORE_PLAN = new Set(["scout", "clarify", "gate:answers", "spec", "gate:spec-approve", "gate:spec-merge", "plan"]);

/**
 * effort1 AC-15: on resume of a story-mode run past plan, the stage's plan file (if there) must be a valid plan
 * by readPlan's rules, so a 0.4.7 plan exits 1 before the lock. At plan the file is a leftover: keepLeftover
 * deletes an invalid one and plans again.
 */
export function requirePlanOnResume(dir: string, cfg: RunConfig, run: RunFile): void {
  if (!plansStory(run.mode) || run.stage === null || BEFORE_PLAN.has(run.next)) return;
  if (run.next === "gate:limit" && run.returnTo !== null && BEFORE_PLAN.has(run.returnTo)) return;
  if (!existsSync(planPath(dir, run.stage))) return;
  readPlan(dir, cfg, run.stage, run.id, run.specApproved);
}

/** The sha256 of a plan file's text, kept in a plan-approve reject (AC-14). */
export const planSha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** Removes the stage's plan and verify.log (AC-14, AC-45). */
export function deletePlan(dir: string, stage: string): void {
  removePlanFiles(dir, stage);
  rmSync(join(dir, stageTmp(stage), "verify.log"), { force: true });
}

/** The criterion texts of a task's ids in the spec; an id the spec lacks is kept as itself. */
export function criteriaOf(specMd: string, ac: string[]): string[] {
  return ac.map((id) => criterionText(specMd, id) || id);
}
