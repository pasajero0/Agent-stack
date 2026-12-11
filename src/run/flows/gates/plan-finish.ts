/**
 * `a` at gate:plan-approve: what the approval does in each mode. A story run gets its sub-tasks. A plan run (ADR 0016)
 * commits the spec and the plan (`../plan-commit.ts`) and ends.
 */
import { newTask, type Ctx } from "../../adapters/run/context.js";
import { commitSpecAndPlan } from "../planner/plan-commit.js";
import type { PlanSubtask } from "../../adapters/run/plan-file.js";
import { approveReplan } from "../planner/replan.js";
import { requireBranch, requireClean } from "../../blocks/role/role-bounds.js";
import type { StepEvent } from "../../core/rules/transitions.js";
import { recordGate } from "../../blocks/gate/common.js";

/** Plan mode: the commit, then the run ends with no task. A refused commit takes the gate record back, so the gate waits again. */
function finishPlanRun(ctx: Ctx, stage: string, tasks: PlanSubtask[]): StepEvent {
  const { run, projectDir: dir } = ctx;
  requireBranch(ctx, run.branch);
  requireClean(dir, "before the commit of the spec and the plan");
  const decisions = run.humanDecisions;
  recordGate(ctx, "gate:plan-approve", "approve");
  try {
    commitSpecAndPlan(ctx, stage);
  } catch (e) {
    run.gates.pop();
    run.humanDecisions = decisions;
    run.status = "waiting";
    throw e;
  }
  // A replan before any sub-task: only its marker and old plan copy are left to remove.
  if (run.replan !== undefined) approveReplan(ctx, stage, tasks);
  run.tasks = [];
  return { type: "plan-committed" };
}

export function approvePlan(ctx: Ctx, stage: string, tasks: PlanSubtask[]): StepEvent {
  const { run } = ctx;
  if (run.mode === "plan") return finishPlanRun(ctx, stage, tasks);
  recordGate(ctx, "gate:plan-approve", "approve");
  // replan1 AC-6, AC-14: a replanned plan keeps the done and deferred records.
  if (run.replan !== undefined) return approveReplan(ctx, stage, tasks);
  run.tasks = tasks.map((t) => newTask(t.id));
  return { type: "approve" };
}
