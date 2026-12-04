/**
 * replan1: the answer `p <reason>` and plain `p` at gate:spec-approve after a change. The driver approves the spec
 * as `a` does, records `replan`, sets the replan marker, keeps the old plan copy and deletes tasks.json, so the plan
 * step rebuilds the sub-tasks not done. Spec: docs/specs/replan1/SPEC.md, Contract "`p <reason>` and plain `p`",
 * AC-2, AC-10.
 */
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeRun } from "../store.js";
import { invalid } from "./card.js";
import type { Ctx } from "./context.js";
import { CONTROL } from "./defer.js";
import { recordGate } from "./gates/common.js";
import { stageTmp, tasksPath } from "./plan-file.js";
import { blobText, commitReason, criteriaChange, MAX_REASON, notDoneIds, rebaseOpenTask, recordedChange, specBlob } from "./spec-change.js";
import type { StepEvent } from "./transitions.js";

/** True for `p` alone or `p` and text: the answer approves a changed spec, then replans. */
export const isReplanAnswer = (s: string): boolean => /^p(\s|$)/.test(s);

/** The old plan copy: tasks.json as it was at the first `p` (replan1 Terms). */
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

/** Step 3: the old plan copy, through a temp file and a rename, if it is missing; then tasks.json is deleted. */
function keepOldPlan(dir: string, stage: string): void {
  const plan = tasksPath(dir, stage);
  const copy = oldPlanPath(dir, stage);
  if (!existsSync(copy) && existsSync(plan)) {
    const tmp = `${copy}.tmp`;
    copyFileSync(plan, tmp);
    renameSync(tmp, copy);
  }
  rmSync(plan, { force: true });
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
  const open = run.tasks.find((t) => t.taskBase !== null && t.commit === null && t.deferred === undefined);
  run.replan = { from, before: run.replan?.before ?? approved, at: new Date().toISOString(), task: open?.id ?? null, patch: null, finished: false };
  writeRun(dir, run);
  keepOldPlan(dir, stage);
  return { type: "replan" };
}
