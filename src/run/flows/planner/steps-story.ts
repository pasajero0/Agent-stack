/**
 * Story mode: clarify, gate:answers (gates/answers.ts), then spec / plan (steps-spec.ts, steps-plan.ts) and
 * the common task loop with `run.attempts` attempts (cycle1 AC-9). Spec: docs/specs/v04/SPEC.md, "Task mode" table, "Gate input",
 * AC-5..AC-9, AC-13, AC-16, AC-22, AC-48, AC-49.
 */
import { relative } from "node:path";
import { RunError } from "../../core/rules/errors.js";
import { clarifyPrompt } from "../../adapters/prompts/prompts.js";
import { parseClarify } from "../../core/rules/schemas-parse.js";
import { isFixId, isTaskDone } from "../../core/rules/task-ids.js";
import { judgeCall } from "../../blocks/role/call.js";
import { deferredIds, verifyIds } from "../task-cycle/accept-card.js";
import { resumeHint, type ModeSteps, type StepHandler } from "../../adapters/run/context.js";
import { answersGate, usedStageIds } from "../gates/answers.js";
import { fixComment } from "../../blocks/gate/common.js";
import { planPath, planSpec, readPlan } from "../../adapters/run/plan-file.js";
import { withFeedback } from "../../blocks/role/role-bounds.js";
import { toLimit } from "../../core/rules/to-limit.js";
import { planTaskInfo } from "./plan-helpers.js";
import { stageOf } from "./spec-helpers.js";
import { planHandlers } from "./steps-plan.js";
import { specHandlers } from "./steps-spec.js";
import { readMapLines, scout, scoutMapPath } from "./steps-scout.js";
import { commandName } from "../../core/config/command.js";

export { offeredStageId, stageIdProblem, usedStageIds } from "../gates/answers.js";

const clarify: StepHandler = async (ctx) => {
  const base = clarifyPrompt(ctx.projectDir, { description: ctx.run.description, used: usedStageIds(ctx), map: readMapLines(scoutMapPath(ctx)) });
  const r = await judgeCall(ctx, "clarify", (fb) => withFeedback(base, [fb]), parseClarify);
  if (r.kind === "fuse") return toLimit(ctx.run, "fuse", "clarify");
  ctx.run.proposal = r.value;
  return { type: "clarified" };
};

export const storyMode: ModeSteps = {
  handlers: { scout, clarify, "gate:answers": answersGate, ...specHandlers, ...planHandlers },

  /**
   * scout1 AC-1: the scout first, then clarify (AC-5); no branch until the answers are confirmed. `--stage`
   * pre-fills the stage id (AC-7).
   */
  start(input) {
    return { next: "scout", tasks: [], newBranch: null, stagePrefill: input.stage };
  },

  taskInfo(ctx, id) {
    const { run } = ctx;
    if (isFixId(id)) {
      const desc = `Fix what the human asked for after rejecting the result of "${run.description}" (stage ${run.stage ?? "?"}): ${fixComment(run, id)}`;
      // defer1 AC-2: with deferred tasks fix-<k> runs the final check's command; empty (skipped) when every task is deferred.
      const ids = verifyIds(run);
      const checkCmd = deferredIds(run).length === 0 ? ".claude/bin/verify" : ids.length === 0 ? "" : `.claude/bin/verify ${ids.join(" ")}`;
      return { id, desc, criteria: [], tier: "M", complexity: "medium", risky: false, fix: true, verify: "", checkCmd };
    }
    const stage = stageOf(run);
    // defer1: checks, review, v and e read the plan against the approved spec, not a spec edit still waiting for approval.
    const t = readPlan(ctx.projectDir, ctx.cfg, stage, run.id, run.specApproved).find((x) => x.id === id);
    if (!t) throw new RunError(`Task ${id} is not in ${relative(ctx.projectDir, planPath(ctx.projectDir, stage))} any more. Restore the plan, then ${resumeHint(run.id)}.`, 1);
    return planTaskInfo(t, planSpec(ctx.projectDir, ctx.cfg, stage, run.specApproved));
  },

  firstTask(ctx) {
    const first = ctx.run.tasks.find((t) => !isFixId(t.id));
    if (!first) throw new RunError(`Run ${ctx.run.id} has no approved tasks; cancel it: ${commandName()} run --cancel ${ctx.run.id}.`, 1);
    return first.id;
  },

  /**
   * The next plan task; after the last one, the first fix task not done (replan1 AC-6: a replan keeps it after the
   * new sub-tasks), else none, so gate:measure follows.
   */
  nextTaskAfter(ctx, id) {
    if (isFixId(id)) return null;
    const plan = ctx.run.tasks.filter((t) => !isFixId(t.id));
    const i = plan.findIndex((t) => t.id === id);
    const fix = ctx.run.tasks.find((t) => isFixId(t.id) && !isTaskDone(t) && t.deferred === undefined);
    return plan[i + 1]?.id ?? fix?.id ?? null;
  },

  /**
   * Every task's verify once more before gate:accept, so a later task that broke an earlier one shows up
   * (AC-21, AC-61). Skipped with one plan task, and after a fix task, whose checks already are this.
   */
  finalCheck(ctx) {
    const last = ctx.run.tasks.at(-1);
    if (last === undefined || isFixId(last.id)) return null;
    const plan = ctx.run.tasks.filter((t) => !isFixId(t.id));
    if (deferredIds(ctx.run).length === 0) return plan.length > 1 ? { label: "verify", cmd: ".claude/bin/verify" } : null;
    // defer1 AC-2: the tasks that are not deferred, in plan order; nothing runs when every task is deferred.
    const ids = verifyIds(ctx.run);
    return plan.length > 1 && ids.length > 0 ? { label: "verify", cmd: `.claude/bin/verify ${ids.join(" ")}` } : null;
  },

};
