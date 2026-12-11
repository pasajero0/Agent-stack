/**
 * replan1: the answer `p <reason>` and plain `p` at gate:spec-approve after a change. The driver approves the spec
 * as `a` does, records `replan`, sets the replan marker, keeps the old plan copy and deletes the plan file, so the plan
 * step rebuilds the sub-tasks not done; the open sub-task's work goes into the replan patch. While the marker is set,
 * the plan step gets the replan block and the checks of the new sub-tasks from here. Spec:
 * docs/specs/replan1/SPEC.md, Contract "`p <reason>` and plain `p`", "Plan step in replan", "gate:plan-approve after a
 * replan", AC-2, AC-3, AC-4, AC-6, AC-10, AC-11, AC-13, AC-14.
 */
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { isRecord } from "../../../utils/is-record.js";
import { RunError } from "../../core/rules/errors.js";
import { writeRun } from "../../core/run-file/store.js";
import { isFixId, isTaskDone } from "../../core/rules/task-ids.js";
import type { CycleRecord } from "../../core/types/types.js";
import { invalid } from "../../blocks/gate/card.js";
import { newTask, resumeHint, type Ctx } from "../../adapters/run/context.js";
import { aboveBase, CONTROL, diffEmpty, resetToBase, writePatch } from "../task-cycle/defer.js";
import { recordGate } from "../../blocks/gate/common.js";
import { parsePlan, parseTasks, planPath, removePlanFiles, specAcIds, stageTmp, type PlanSubtask } from "../../adapters/run/plan-file.js";
import { blobText, commitReason, MAX_REASON, rebaseOpenTask, recordedChange, specBlob } from "./spec-change.js";
import { criteriaChange, criteriaLine, notDoneIds, type CriteriaChange } from "./spec-criteria.js";
import { parseNext, type StepEvent } from "../../core/rules/transitions.js";

/** True for `p` alone or `p` and text: the answer approves a changed spec, then replans. */
export const isReplanAnswer = (s: string): boolean => /^p(\s|$)/.test(s);

/** The old plan copy: the plan file as it was at the first `p` (replan1 Terms). */
export const oldPlanPath = (dir: string, stage: string): string => join(dir, stageTmp(stage), "tasks.before-replan.json");

/** The refusal of `p`, or null when it can be taken. The checks of `a` hold, apart from the plan check. */
function refusal(ctx: Ctx, stage: string, file: string, approved: string, reason: string | null): string | null {
  const dir = ctx.projectDir;
  if (reason !== null && (reason.length > MAX_REASON || CONTROL.test(reason))) return `The reason must be one line of at most ${MAX_REASON} characters.`;
  if (reason === null && !recordedChange(dir, file, approved)) {
    return "Answer a and one line on why the spec changed; the driver writes the ## Changes entry and commits the spec.";
  }
  const change = criteriaChange(blobText(dir, approved), readFileSync(join(dir, file), "utf8"));
  if (notDoneIds(ctx, stage).length === 0 && change.added.length === 0 && change.changed.length === 0) {
    return "Nothing to rebuild: every sub-task is done or deferred and no criterion was added or changed. Answer a <reason>.";
  }
  return null;
}

/** Step 3: the old plan copy, through a temp file and a rename, if it is missing; then the plan file is deleted. */
function keepOldPlan(dir: string, stage: string): void {
  const plan = planPath(dir, stage);
  const copy = oldPlanPath(dir, stage);
  if (!existsSync(copy) && existsSync(plan)) {
    const tmp = `${copy}.tmp`;
    copyFileSync(plan, tmp);
    renameSync(tmp, copy);
  }
  removePlanFiles(dir, stage);
}

/**
 * `p <reason>` or plain `p` at gate:spec-approve after a change. A refusal goes through the gate's invalid answer
 * (null at a terminal, nothing changed); a refused spec commit exits 1 before the marker is set (defer1 AC-11).
 */
export function replanChanged(ctx: Ctx, stage: string, file: string, answer: string): StepEvent | null {
  const { run } = ctx;
  const dir = ctx.projectDir;
  const approved = run.specApproved;
  if (approved === null) throw new Error("gate:spec-approve: no approved spec to change");
  const rest = answer.slice(1).trim();
  const reason = rest === "" ? null : rest;
  const problem = refusal(ctx, stage, file, approved, reason);
  if (problem !== null) {
    invalid(ctx, problem);
    return null;
  }
  // Step 1: the spec approval of `a`; the one gate record is `replan`.
  if (reason === null) recordGate(ctx, "gate:spec-approve", "replan");
  else commitReason(ctx, stage, file, reason, "replan");
  run.specApproved = specBlob(dir, file);
  rebaseOpenTask(ctx);
  // Step 2: the marker; one already there keeps its from and before (AC-14).
  const from = run.replan?.from ?? run.returnTo;
  if (from === null) throw new Error("gate:spec-approve: a changed spec with no returnTo");
  const open = run.tasks.find((t) => t.taskBase !== null && !isTaskDone(t) && t.deferred === undefined);
  run.replan = { from, before: run.replan?.before ?? approved, at: new Date().toISOString(), task: open?.id ?? null, patch: null, finished: false };
  writeRun(dir, run);
  return finishReplan(ctx, stage);
}

/**
 * The replan patch: `.claude/tmp/runs/<run id>/replan-<n>-<task>.patch`, relative to the project; `<n>` counts the
 * `replan` records so far. The run folder keeps one run's patch apart from another's with the same `<n>` and task.
 */
function replanPatchPath(ctx: Ctx, task: string): string {
  const n = ctx.run.gates.filter((g) => g.gate === "gate:spec-approve" && g.decision === "replan").length;
  return `.claude/tmp/runs/${ctx.run.id}/replan-${n}-${task}.patch`;
}

/**
 * Steps 3 to 6 of `p`; `--resume` runs them again while the marker's `finished` is false (AC-13). The old plan copy
 * and the replan patch are written once and never overwritten; the open sub-task's work goes into the patch, the
 * tree goes back to its base, and its base becomes null, so it is not done (AC-3).
 */
export function finishReplan(ctx: Ctx, stage: string): StepEvent {
  const { run } = ctx;
  const marker = run.replan;
  if (marker === undefined) throw new Error("gate:spec-approve: no replan marker to finish");
  keepOldPlan(ctx.projectDir, stage);
  const t = marker.task === null ? undefined : run.tasks.find((x) => x.id === marker.task);
  const base = t?.taskBase ?? null;
  if (t !== undefined && base !== null) {
    // A reset below a done commit would move the branch: never lose a done commit (Constraints).
    if (!aboveBase(ctx, base)) throw new RunError(`HEAD is not above ${t.id}'s base ${base.slice(0, 7)}; move the branch back, then ${resumeHint(run.id)}.`, 1);
    // Step 4: a patch already there is kept (a resume after the write); an empty diff gives no file.
    const rel = replanPatchPath(ctx, t.id);
    if (existsSync(join(ctx.projectDir, rel))) marker.patch = rel;
    else if (!diffEmpty(ctx, base)) {
      writePatch(ctx, base, rel);
      marker.patch = rel;
    }
    // Step 5: the tree back at the base; the sub-task is not done.
    resetToBase(ctx, base);
    t.taskBase = null;
  }
  // Step 6.
  marker.finished = true;
  return { type: "replan" };
}

/** Done (a commit) or deferred: the record stays as it is through a replan (replan1 Terms, m2). */
const kept = (t: CycleRecord): boolean => t.deferred !== undefined || isTaskDone(t);

/**
 * `a` at gate:plan-approve while the marker is set (replan1 AC-6, AC-14). `run.tasks` becomes the done and deferred
 * records unchanged, a new record per new sub-task, then the fix records not done, each reset with its id kept.
 * Done and deferred fix records stay before the new sub-tasks, so the last record is a plan sub-task or a fix not
 * done. The marker and the old plan copy go. From implement or gate:accept the run goes to the first new sub-task
 * (`replanned`, no base-check); from gate:plan-approve no plan was approved before, so base-check runs (`approve`).
 */
export function approveReplan(ctx: Ctx, stage: string, tasks: PlanSubtask[]): StepEvent {
  const { run } = ctx;
  const marker = run.replan;
  if (marker === undefined) throw new Error("gate:plan-approve: no replan marker to approve");
  const keptPlan = run.tasks.filter((t) => !isFixId(t.id) && kept(t));
  const keptFix = run.tasks.filter((t) => isFixId(t.id) && kept(t));
  const keptIds = new Set(keptPlan.map((t) => t.id));
  const fresh = tasks.filter((t) => !keptIds.has(t.id)).map((t) => newTask(t.id));
  const from = parseNext(marker.from).kind;
  const goOn = from === "implement" || from === "gate:accept";
  const first = fresh[0]?.id;
  // The plan role always returns a new sub-task; only a hand edit of the plan file while the gate waits removes them all.
  if (goOn && first === undefined) throw new RunError(`The replanned plan has no new sub-task. Restore ${relative(ctx.projectDir, planPath(ctx.projectDir, stage))}, then ${resumeHint(run.id)}.`, 1);
  // The fix keeps its id, so fixComment still finds its reject; its last feedback stays (at the reject, the human's text).
  const fixes = run.tasks.filter((t) => isFixId(t.id) && !kept(t)).map((t) => ({ ...newTask(t.id), lastFeedback: t.lastFeedback }));
  run.tasks = [...keptPlan, ...keptFix, ...fresh, ...fixes];
  delete run.replan;
  rmSync(oldPlanPath(ctx.projectDir, stage), { force: true });
  return goOn && first !== undefined ? { type: "replanned", task: first } : { type: "approve" };
}

/** One plan file entry as it is on disk: the driver copies done and deferred entries unchanged (m3). */
export type PlanEntry = Record<string, unknown>;

/** What the plan step needs while the marker is set (replan1 Contract "Plan step in replan"). */
export interface Replanning {
  /** The entries of the done sub-tasks, from the old plan copy, in its order. */
  done: PlanEntry[];
  /** The entries of the deferred sub-tasks, from the old plan copy, in its order. */
  deferred: PlanEntry[];
  /** The ids of the done and deferred records of the run file: a new sub-task must not reuse one. */
  keptIds: string[];
  /** The criteria change between the marker's `before` and `specApproved`. */
  change: CriteriaChange;
}

/**
 * The entries of the old plan copy; none when it is missing or not a plan. The ids of the done and deferred records
 * still stay out of the new sub-tasks (`keptIds`).
 */
function oldEntries(dir: string, stage: string): PlanEntry[] {
  const file = oldPlanPath(dir, stage);
  if (!existsSync(file)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(raw) && Array.isArray(raw.tasks) ? raw.tasks.filter(isRecord) : [];
  } catch {
    return [];
  }
}

const entryId = (e: PlanEntry): string => (typeof e.id === "string" ? e.id : "");
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The replan state while the marker is set, or null with no marker. Done means the record has a commit (replan1 Terms). */
export function replanning(ctx: Ctx, stage: string): Replanning | null {
  const { run } = ctx;
  const marker = run.replan;
  if (marker === undefined) return null;
  const dir = ctx.projectDir;
  const rec = (e: PlanEntry) => run.tasks.find((t) => t.id === entryId(e));
  const entries = oldEntries(dir, stage);
  const after = run.specApproved === null ? "" : blobText(dir, run.specApproved);
  return {
    done: entries.filter((e) => {
      const r = rec(e);
      return r !== undefined && r.deferred === undefined && isTaskDone(r);
    }),
    deferred: entries.filter((e) => rec(e)?.deferred !== undefined),
    keptIds: run.tasks.filter(kept).map((t) => t.id),
    change: criteriaChange(blobText(dir, marker.before), after),
  };
}

/** The replan block of the plan prompt (replan1 AC-4). */
export function replanPrompt(r: Replanning): { done: { id: string; ac: string[]; desc: string; verify: string }[]; deferred: string[]; criteria: string } {
  return {
    done: r.done.map((e) => ({ id: entryId(e), ac: strings(e.ac), desc: typeof e.desc === "string" ? e.desc : "", verify: typeof e.verify === "string" ? e.verify : "" })),
    deferred: r.deferred.map(entryId),
    criteria: criteriaLine(r.change),
  };
}

/** The plan file entry of a new sub-task, as the plan step writes it (`passes: false`). */
export function newEntry(t: PlanSubtask): PlanEntry {
  return {
    id: t.id,
    ac: t.ac,
    tier: t.tier,
    complexity: t.complexity,
    ...(t.splitReason !== undefined ? { splitReason: t.splitReason } : {}),
    desc: t.desc,
    verify: t.verify,
    passes: false,
  };
}

/**
 * The new sub-tasks of a replan output, or the problems that refuse it (replan1 Contract "Plan step in replan",
 * AC-11): the rules of a fresh plan apart from coverage, no done or deferred id again, no id the spec lacks, every
 * added or changed id in a new sub-task, and the whole plan covers the spec.
 */
export function checkReplan(r: Replanning, stage: string, specMd: string, tasks: unknown): { tasks: PlanSubtask[] } | { problems: string[] } {
  const fresh = parseTasks(JSON.stringify({ stage, tasks }));
  if (typeof fresh === "string") return { problems: [fresh] };
  const kept = new Set([...r.done, ...r.deferred].map(entryId).concat(r.keptIds));
  const specIds = specAcIds(specMd);
  const problems: string[] = [];
  for (const t of fresh) {
    if (kept.has(t.id)) problems.push(`task ${t.id} is done or deferred; use a new id`);
    for (const ac of t.ac) if (!specIds.includes(ac)) problems.push(`task ${t.id} covers ${ac}, which the spec does not have`);
  }
  const covered = new Set(fresh.flatMap((t) => t.ac));
  const need = [...r.change.added, ...r.change.changed].filter((id) => !covered.has(id));
  if (need.length > 0) problems.push(`no new sub-task covers ${need.join(", ")}, which were added or changed`);
  if (problems.length > 0) return { problems };
  const whole = parsePlan(JSON.stringify({ stage, tasks: replanEntries(r, fresh) }), specMd, false);
  return typeof whole === "string" ? { problems: [whole] } : { tasks: fresh };
}

/** The plan file of a replan: the done entries unchanged, then the deferred ones, then the new sub-tasks (AC-4). */
export const replanEntries = (r: Replanning, fresh: PlanSubtask[]): PlanEntry[] => [...r.done, ...r.deferred, ...fresh.map(newEntry)];

/**
 * True when a leftover plan file passes the replan checks: it starts with the done and deferred entries of the old
 * plan copy, unchanged, and the rest are new sub-tasks that `checkReplan` takes (replan1 Contract, `keepLeftover`).
 */
export function leftoverPasses(r: Replanning, stage: string, specMd: string, text: string): boolean {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return false;
  }
  if (!isRecord(raw) || !Array.isArray(raw.tasks)) return false;
  const kept = [...r.done, ...r.deferred];
  if (JSON.stringify(raw.tasks.slice(0, kept.length)) !== JSON.stringify(kept)) return false;
  // A new entry was written with passes: false, so the checks are those of the role's output.
  return "tasks" in checkReplan(r, stage, specMd, raw.tasks.slice(kept.length));
}
