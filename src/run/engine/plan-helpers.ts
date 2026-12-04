/**
 * Helpers the plan step and gate:plan-approve share; this module imports no step file, so a gate imports it
 * without a cycle. Spec: docs/specs/v04/SPEC.md, "Task mode" table; allow1 AC-5, AC-13; effort1 AC-2..AC-5, AC-17,
 * AC-18.
 */
import { allowedList, checkFailed } from "../allow-list.js";
import { RunError } from "../errors.js";
import { isRisky } from "../prompts.js";
import { parseRoute, type Route, type Routing } from "../routing.js";
import type { RunTask } from "../types.js";
import { resumeHint, type Ctx, type TaskInfo } from "./context.js";
import { criteriaOf, type PlanTask } from "./plan-file.js";

/** A plan task as implement, checks and review see it; risky for every tier (effort1 AC-4). */
export function planTaskInfo(t: PlanTask, specMd: string): TaskInfo {
  const criteria = criteriaOf(specMd, t.ac);
  const risky = [t.desc, ...criteria].some(isRisky);
  return { id: t.id, desc: t.desc, criteria, tier: t.tier, complexity: t.complexity, risky, fix: false, verify: t.verify };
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
 * The route of an implement attempt, never stored (effort1 AC-2..AC-5, AC-17, AC-18). In order: retry (an attempt
 * after the first, or a fix task), risky, the cell `routing.<tier>.<complexity>`. Q1 carries the quick cell
 * (the run file's `cell`, else M·medium) in its task info; a fix task and Q1 are never risky.
 */
export function implementRoute(routing: Routing, info: TaskInfo, task: RunTask): Route {
  const value = task.attempts > 1 || info.fix ? routing.retry : info.risky ? routing.risky : routing[info.tier][info.complexity];
  const route = parseRoute(value);
  // The routing passed checkRouting when the run started or resumed.
  if (route === null) throw new RunError(`gates.json routing has no valid route for ${info.id}: ${String(value)}.`, 1);
  return route;
}
