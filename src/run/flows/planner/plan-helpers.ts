/**
 * Helpers the plan step and gate:plan-approve share; this module imports no step file, so a gate imports it
 * without a cycle. Spec: docs/specs/v04/SPEC.md, "Task mode" table; allow1 AC-5, AC-13; effort1 AC-2..AC-5, AC-17,
 * AC-18.
 */
import { allowedList, checkFailed } from "../../core/config/allow-list.js";
import { RunError } from "../../core/rules/errors.js";
import { isRisky } from "../../adapters/prompts/prompts.js";
import type { Routing } from "../../core/types/types.js";
import { parseRoute, type Route } from "../../../shared/routing-check.js";
import type { CycleRecord } from "../../core/types/types.js";
import { resumeHint, type Ctx, type TaskInfo } from "../../adapters/run/context.js";
import { criteriaOf, type PlanSubtask } from "../../adapters/run/plan-file.js";

/** A plan task as implement, checks and review see it; risky for every tier (effort1 AC-4). */
export function planTaskInfo(t: PlanSubtask, specMd: string): TaskInfo {
  const criteria = criteriaOf(specMd, t.ac);
  const risky = [t.desc, ...criteria].some(isRisky);
  return { id: t.id, desc: t.desc, criteria, tier: t.tier, complexity: t.complexity, risky, fix: false, verify: t.verify, checkCmd: `.claude/bin/verify ${t.id}` };
}

/** A broken allow list check: exit 1 with `next` kept and the resume hint (allow1 AC-5). */
export const allowFailed = (ctx: Ctx, why: string): RunError => new RunError(checkFailed(why, resumeHint(ctx.run.id)), 1);

/** `allowed --list`: the effective list (allow1 AC-13). */
export function effectiveList(ctx: Ctx): string[] {
  const list = allowedList(ctx.projectDir);
  if (list.kind === "failed") throw allowFailed(ctx, list.why);
  return list.entries;
}

/**
 * The route of an implement attempt, never stored (effort1 AC-2..AC-5, AC-18; Q1). In order: retry (an attempt
 * after the first whose cause was the model's weakness), risky, the cell `routing.<tier>.<complexity>`. task-1 carries
 * the task cell (the run file's `cell`, else M·medium) in its task info; a fix task carries M·medium in story mode
 * and the task cell in task mode. A fix task and task-1 are never risky.
 */
export function implementRoute(routing: Routing, info: TaskInfo, task: CycleRecord): Route {
  // Q1: a retry whose cause was not the model (counted in task.keptRoute) keeps the task's own route; so does the
  // first attempt of a fix task, since the human asked for the fix at gate:measure or gate:accept.
  const retry = task.attempts - (task.keptRoute ?? 0) > 1;
  const value = retry ? routing.retry : info.risky ? routing.risky : routing[info.tier][info.complexity];
  const route = parseRoute(value);
  // The routing passed checkRouting when the run started or resumed.
  if (route === null) throw new RunError(`gates.json routing has no valid route for ${info.id}: ${String(value)}.`, 1);
  return route;
}
