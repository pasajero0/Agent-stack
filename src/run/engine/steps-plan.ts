/**
 * Task mode: the plan step; gate:plan-approve is in gates/plan-approve.ts. Spec: docs/specs/v04/SPEC.md, "Task mode" table, "Valid
 * plan", AC-12, AC-13, AC-14, AC-19, AC-20, AC-40, AC-45, AC-49, AC-52, AC-57, AC-68.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { allowedList, checkFailed } from "../allow-list.js";
import { RunError } from "../errors.js";
import { headSha } from "../git.js";
import { isRisky, planPrompt } from "../prompts.js";
import { parsePlanOut } from "../schemas.js";
import type { GateRecord, RunFile } from "../types.js";
import { judgeCall } from "./call.js";
import { resumeHint, type Ctx, type StepHandler, type TaskInfo } from "./context.js";
import { humanFeedback } from "./gates/common.js";
import { planApproveGate } from "./gates/plan-approve.js";
import { criteriaOf, deletePlan, parsePlan, planSha256, readSpec, tasksPath, type PlanTask } from "./plan-file.js";
import { boundsFeedback, checkRole, guardRole, requireBranch, requireClean, undoGit, undoOutside, withFeedback, type RoleMark } from "./role-bounds.js";
import { lastCallOutput } from "./steps-implement.js";
import { toLimit } from "./task-core.js";
import { readMapLines, scoutMapPath } from "./steps-scout.js";
import { proposalOf, stageOf } from "./steps-spec.js";

/** A plan task as implement, checks and review see it; risky for every tier (effort1 AC-4). */
export function planTaskInfo(t: PlanTask, specMd: string): TaskInfo {
  const criteria = criteriaOf(specMd, t.ac);
  const risky = [t.desc, ...criteria].some(isRisky);
  return { id: t.id, desc: t.desc, criteria, tier: t.tier, complexity: t.complexity, risky, fix: false, verify: t.verify };
}

const lastPlanGate = (run: RunFile): GateRecord | undefined => [...run.gates].reverse().find((g) => g.gate === "gate:plan-approve");

/** The last plan-approve decision, if it was a reject: the plan run answers its comment. */
function lastReject(run: RunFile): GateRecord | null {
  const last = lastPlanGate(run);
  return last?.decision === "reject" ? last : null;
}

/**
 * A tasks.json left by an interrupted plan call, kept for the gate when valid (with the needsHumanDecision of
 * a plan call newer than the last plan-approve decision, if any). The rejected plan itself (a kill between the
 * reject and its deletion: its sha256, or for a record without one an mtime not newer than the reject) and an
 * invalid one are deleted; guard-file blocks the role from rewriting an existing file.
 */
function keepLeftover(ctx: Ctx, stage: string, specMd: string): boolean {
  const dir = ctx.projectDir;
  const file = tasksPath(dir, stage);
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf8");
  const reject = lastReject(ctx.run);
  const rejected =
    reject !== null && (reject.planSha256 !== undefined ? reject.planSha256 === planSha256(text) : statSync(file).mtimeMs <= Date.parse(reject.at));
  if (!rejected && typeof parsePlan(text, specMd) !== "string") {
    const gate = lastPlanGate(ctx.run);
    const since = gate === undefined ? null : Date.parse(gate.at);
    ctx.run.humanDecisions.push(...(lastCallOutput(ctx, "plan", parsePlanOut, since)?.needsHumanDecision ?? []));
    return true;
  }
  deletePlan(dir, stage);
  return false;
}

/** Writes the checked plan as `tasks.json` (AC-12): the role has no write tool, since Claude Code guards `.claude/`. */
function writePlan(file: string, stage: string, tasks: PlanTask[]): void {
  mkdirSync(dirname(file), { recursive: true });
  const out = tasks.map((t) => ({
    id: t.id,
    ac: t.ac,
    tier: t.tier,
    complexity: t.complexity,
    ...(t.splitReason !== undefined ? { splitReason: t.splitReason } : {}),
    desc: t.desc,
    verify: t.verify,
    passes: false,
  }));
  writeFileSync(file, JSON.stringify({ stage, tasks: out }, null, 2) + "\n");
}

/**
 * Runs the plan role, checks its tasks as a valid plan in bounds and writes them (AC-12). A violation is undone
 * and re-run once (AC-40, AC-45); a role that asks for a decision instead goes to gate:limit (AC-57).
 */
const planStep: StepHandler = async (ctx) => {
  const { run, cfg } = ctx;
  const dir = ctx.projectDir;
  // AC-52: the mark below is the run branch's HEAD; on another branch (switched while a gate waited) the undo would move the run branch.
  requireBranch(ctx, run.branch);
  // AC-49: the undo below removes everything outside .claude/tmp/, so the tree must be clean before the role.
  requireClean(dir, "before the plan role");
  const stage = stageOf(run);
  const specMd = readSpec(dir, cfg, stage);
  const file = tasksPath(dir, stage);
  if (keepLeftover(ctx, stage, specMd)) return { type: "planned" };
  const mark: RoleMark = { head: headSha(dir), branch: run.branch };
  const reject = lastReject(run);
  const base = planPrompt(dir, {
    stage,
    title: proposalOf(run).stage.title,
    comment: reject?.comment ?? null,
    map: readMapLines(scoutMapPath(ctx)),
    // allow1 AC-13: the role writes each verify from the effective list; AC-9: it hears what the last plan had refused.
    allowed: effectiveList(ctx),
    refused: reject?.refused ?? [],
  });
  const human = humanFeedback(run);
  let feedback: string | null = null;
  let last: string[] = [];
  for (let round = 0; round < 2; round++) {
    // AC-32: the denials of a call that is undone are dropped.
    const kept = run.humanDecisions.length;
    const r = await guardRole(ctx, mark, () => judgeCall(ctx, "plan", (fb) => withFeedback(base, [human, feedback, fb]), parsePlanOut));
    if (r.kind === "fuse") {
      undoGit(ctx, mark);
      return toLimit(ctx, "fuse", "plan");
    }
    const { problems, outside } = checkRole(ctx, mark, () => false);
    const plan = parsePlan(JSON.stringify({ stage, tasks: r.value.tasks }), specMd);
    // The role returns `tasks` and never sees the file, so the error names its output (it was told not to write).
    if (typeof plan === "string") problems.push(plan.replace("tasks.json needs a non-empty tasks array", "your tasks output must be a non-empty array"));
    if (problems.length === 0 && typeof plan !== "string") {
      writePlan(file, stage, plan);
      run.humanDecisions.push(...r.value.needsHumanDecision);
      return { type: "planned" };
    }
    undoOutside(ctx, mark, outside);
    deletePlan(dir, stage);
    if (typeof plan === "string" && r.value.needsHumanDecision.length > 0) {
      // AC-57: the role asks instead of planning; a blind re-run would ask again.
      run.humanDecisions.push(...r.value.needsHumanDecision);
      return toLimit(ctx, "decision", "plan");
    }
    run.humanDecisions.length = kept;
    last = problems;
    feedback = boundsFeedback("plan", problems);
    ctx.out(`plan: ${problems.join("; ")}.${round === 0 ? " Undone; running plan once more." : ""}`);
  }
  throw new RunError(`The plan role failed twice (${last.join("; ")}). The run stays at plan; ${resumeHint(run.id)} tries again.`, 1);
};

/** A broken allow list check: exit 1 with `next` kept and the resume hint (allow1 AC-5). */
export const allowFailed = (ctx: Ctx, why: string): RunError => new RunError(checkFailed(why, resumeHint(ctx.run.id)), 1);

/** `allowed --list`: the effective list (allow1 AC-13). */
export function effectiveList(ctx: Ctx): string[] {
  const list = allowedList(ctx.projectDir);
  if (list.kind === "failed") throw allowFailed(ctx, list.why);
  return list.entries;
}

export const planHandlers = { plan: planStep, "gate:plan-approve": planApproveGate };
