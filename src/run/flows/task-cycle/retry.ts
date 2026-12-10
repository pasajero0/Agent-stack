/**
 * A failed attempt: a new attempt or gate:limit. Spec: docs/specs/v04/SPEC.md, AC-33; docs/specs/cycle1/SPEC.md,
 * AC-9 (cycle1). Imports task-core.ts; task-core.ts never imports cycle/ (no cycle).
 */
import type { CycleRecord } from "../../core/types/types.js";
import type { Ctx } from "../../adapters/run/context.js";
import { toLimit } from "../../core/rules/to-limit.js";
import { taskNext, type StepEvent } from "../../core/rules/transitions.js";

/**
 * A failed attempt: feedback recorded, then a new attempt or gate:limit (attempts) (AC-33). cycle1 AC-9: one limit,
 * `run.attempts` of gates.json, in both modes; AC-12: a task above it (a 0.6.8 run file) stops at its next failure.
 */
export function failAttempt(ctx: Ctx, task: CycleRecord, feedback: string, keepRoute = false): StepEvent {
  task.lastFeedback = feedback;
  if (task.attempts < ctx.cfg.attempts) {
    task.attempts += 1;
    // Q1: a failure that is not the model's weakness does not move the retry to the retry model.
    if (keepRoute) task.keptRoute = (task.keptRoute ?? 0) + 1;
    return { type: "retry" };
  }
  return toLimit(ctx.run, "attempts", taskNext("implement", task.id));
}
