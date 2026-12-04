/**
 * Task mode: clarify, gate:answers (gates/answers.ts), then spec / plan (steps-spec.ts, steps-plan.ts) and
 * the common task loop with `run.attempts` attempts (cycle1 AC-9). Spec: docs/specs/v04/SPEC.md, "Task mode" table, "Gate input",
 * AC-5..AC-9, AC-13, AC-16, AC-22, AC-48, AC-49.
 */
import { RunError } from "../errors.js";
import { clarifyPrompt } from "../prompts.js";
import { parseClarify } from "../schemas-parse.js";
import { judgeCall } from "./call.js";
import { deferredIds, verifyIds } from "./accept-card.js";
import { resumeHint, type ModeSteps, type StepHandler } from "./context.js";
import { answersGate, usedStageIds } from "./gates/answers.js";
import { fixComment } from "./gates/common.js";
import { planSpec, readPlan } from "./plan-file.js";
import { withFeedback } from "./role-bounds.js";
import { lintItems, toLimit } from "./task-core.js";
import { planTaskInfo } from "./plan-helpers.js";
import { stageOf } from "./spec-helpers.js";
import { planHandlers } from "./steps-plan.js";
import { specHandlers } from "./steps-spec.js";
import { readMapLines, scout, scoutMapPath } from "./steps-scout.js";
import { commandName } from "./command.js";

export { offeredStageId, stageIdProblem, usedStageIds } from "./gates/answers.js";

const isFix = (id: string): boolean => /^F\d+$/.test(id);

const clarify: StepHandler = async (ctx) => {
  const base = clarifyPrompt(ctx.projectDir, { description: ctx.run.description, used: usedStageIds(ctx), map: readMapLines(scoutMapPath(ctx)) });
  const r = await judgeCall(ctx, "clarify", (fb) => withFeedback(base, [fb]), parseClarify);
  if (r.kind === "fuse") return toLimit(ctx, "fuse", "clarify");
  ctx.run.proposal = r.value;
  return { type: "clarified" };
};

export const taskMode: ModeSteps = {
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
    if (isFix(id)) {
      const desc = `Fix what the human asked for after rejecting the result of "${run.description}" (stage ${run.stage ?? "?"}): ${fixComment(run, id)}`;
      return { id, desc, criteria: [], tier: "M", complexity: "medium", risky: false, fix: true, verify: "" };
    }
    const stage = stageOf(run);
    // defer1: checks, review, v and e read the plan against the approved spec, not a spec edit still waiting for approval.
    const t = readPlan(ctx.projectDir, ctx.cfg, stage, run.id, run.specApproved).find((x) => x.id === id);
    if (!t) throw new RunError(`Task ${id} is not in .claude/tmp/${stage}/tasks.json any more. Restore the plan, then ${resumeHint(run.id)}.`, 1);
    return planTaskInfo(t, planSpec(ctx.projectDir, ctx.cfg, stage, run.specApproved));
  },

  /**
   * A plan task: its verify through `.claude/bin/verify <id>`, plus lint (AC-19); F<k>: every task's verify plus
   * lint (AC-22). A plan task id is one shell word: parsePlan accepts only [A-Za-z0-9._-].
   */
  checkItems(ctx, task) {
    // defer1 AC-2: with deferred tasks F<k> runs the final check's command; empty (skipped) when every task is deferred.
    const ids = verifyIds(ctx.run);
    const fixVerify = deferredIds(ctx.run).length === 0 ? ".claude/bin/verify" : ids.length === 0 ? "" : `.claude/bin/verify ${ids.join(" ")}`;
    const verify = isFix(task.id) ? fixVerify : `.claude/bin/verify ${task.id}`;
    return [{ label: "verify", cmd: verify }, ...lintItems(ctx, task)];
  },

  /** Task mode reviews every task, an empty diff included (AC-20, AC-46). */
  needsReview: () => true,

  firstTask(ctx) {
    const first = ctx.run.tasks.find((t) => !isFix(t.id));
    if (!first) throw new RunError(`Run ${ctx.run.id} has no approved tasks; cancel it: ${commandName()} run --cancel ${ctx.run.id}.`, 1);
    return first.id;
  },

  /**
   * The next plan task; after the last one, the first fix task not done (replan1 AC-6: a replan keeps it after the
   * new sub-tasks), else none, so gate:measure follows.
   */
  nextTaskAfter(ctx, id) {
    if (isFix(id)) return null;
    const plan = ctx.run.tasks.filter((t) => !isFix(t.id));
    const i = plan.findIndex((t) => t.id === id);
    const fix = ctx.run.tasks.find((t) => isFix(t.id) && t.commit === null && t.deferred === undefined);
    return plan[i + 1]?.id ?? fix?.id ?? null;
  },

  /**
   * A plan task's own verify through `verify --dry`: guarded like every verify, nothing recorded (AC-63). A fix
   * task has an empty verify today; the isFix test keeps it out even if that changes.
   */
  startCheck(_ctx, task, info) {
    return isFix(task.id) || info.verify.trim() === "" ? null : `.claude/bin/verify --dry ${task.id}`;
  },

  /**
   * Every task's verify once more before gate:accept, so a later task that broke an earlier one shows up
   * (AC-21, AC-61). Skipped with one plan task, and after a fix task, whose checks already are this.
   */
  finalCheck(ctx) {
    const last = ctx.run.tasks.at(-1);
    if (last === undefined || isFix(last.id)) return null;
    const plan = ctx.run.tasks.filter((t) => !isFix(t.id));
    if (deferredIds(ctx.run).length === 0) return plan.length > 1 ? { label: "verify", cmd: ".claude/bin/verify" } : null;
    // defer1 AC-2: the tasks that are not deferred, in plan order; nothing runs when every task is deferred.
    const ids = verifyIds(ctx.run);
    return plan.length > 1 && ids.length > 0 ? { label: "verify", cmd: `.claude/bin/verify ${ids.join(" ")}` } : null;
  },

};
