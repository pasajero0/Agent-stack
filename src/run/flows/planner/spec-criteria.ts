/**
 * What a spec change means for the plan (replan1): the AC ids added, changed and removed, and the sub-tasks not done.
 * Apart from spec-change.ts to keep each file under the line limit (ADR 0012).
 */
import { existsSync, readFileSync } from "node:fs";
import { isRecord } from "../../../utils/is-record.js";
import { criterionText } from "../../adapters/prompts/prompts.js";
import { isFixId, isTaskDone } from "../../core/rules/task-ids.js";
import type { CycleRecord } from "../../core/types/types.js";
import type { Ctx } from "../../adapters/run/context.js";
import { planPath, specAcIds } from "../../adapters/run/plan-file.js";

/** The AC ids added, changed and removed between two spec texts (replan1 Terms "Criteria change"). */
export interface CriteriaChange {
  added: string[];
  changed: string[];
  removed: string[];
}

/** A criterion's text with each whitespace run as one space and the ends trimmed. */
const normalised = (md: string, id: string): string => criterionText(md, id).replace(/\s+/g, " ").trim();

/** The criteria change from the approved spec text to the new one; ids come from `specAcIds`. */
export function criteriaChange(before: string, after: string): CriteriaChange {
  const old = specAcIds(before);
  const now = specAcIds(after);
  return {
    added: now.filter((id) => !old.includes(id)),
    changed: now.filter((id) => old.includes(id) && normalised(before, id) !== normalised(after, id)),
    removed: old.filter((id) => !now.includes(id)),
  };
}

/** The `criteria:` card line (replan1 Contract "Changed-spec card"); empty groups are left out. */
export function criteriaLine(c: CriteriaChange): string {
  const parts = [
    c.added.length > 0 ? `added ${c.added.join(", ")}` : "",
    c.changed.length > 0 ? `changed ${c.changed.join(", ")}` : "",
    c.removed.length > 0 ? `removed ${c.removed.join(", ")}` : "",
  ].filter((p) => p !== "");
  return parts.length === 0 ? "criteria: none added, changed or removed" : `criteria: ${parts.join(" · ")}`;
}

/** The sub-task ids of the stage's plan file, in plan order; empty when it is missing or unreadable. */
function planIds(dir: string, stage: string): string[] {
  const file = planPath(dir, stage);
  if (!existsSync(file)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!isRecord(raw) || !Array.isArray(raw.tasks)) return [];
    return raw.tasks.flatMap((t: unknown) => (isRecord(t) && typeof t.id === "string" ? [t.id] : []));
  } catch {
    return [];
  }
}

/** The plan sub-tasks of a changed spec: those not done and not deferred, and the deferred ones, in plan order. */
function planState(ctx: Ctx, stage: string): { notDone: string[]; deferred: string[] } {
  const { tasks } = ctx.run;
  const rec = (id: string): CycleRecord | undefined => tasks.find((t) => t.id === id);
  const plan = planIds(ctx.projectDir, stage);
  const ids = plan.length > 0 ? plan : tasks.filter((t) => !isFixId(t.id)).map((t) => t.id);
  return {
    notDone: ids.filter((id) => rec(id)?.deferred === undefined && (rec(id)?.commit ?? null) === null),
    deferred: ids.filter((id) => rec(id)?.deferred !== undefined),
  };
}

/** The plan sub-tasks that are not done and not deferred, in plan order (replan1 Contract). */
export const notDoneIds = (ctx: Ctx, stage: string): string[] => planState(ctx, stage).notDone;

/**
 * The sub-task lines of a changed-spec card: `not done`, then `deferred (kept)` and `fix not done (kept)` when there
 * is one. Done means the run-file record has a commit; a fix sub-task (fix-<k>) is never in `not done`.
 */
export function replanTaskLines(ctx: Ctx, stage: string): string[] {
  const { tasks } = ctx.run;
  const { notDone, deferred } = planState(ctx, stage);
  const fixes = tasks.filter((t) => isFixId(t.id) && !isTaskDone(t) && t.deferred === undefined).map((t) => t.id);
  return [
    `not done: ${notDone.length > 0 ? notDone.join(", ") : "none"}`,
    ...(deferred.length > 0 ? [`deferred (kept): ${deferred.join(", ")}`] : []),
    ...(fixes.length > 0 ? [`fix not done (kept): ${fixes.join(", ")}`] : []),
  ];
}
