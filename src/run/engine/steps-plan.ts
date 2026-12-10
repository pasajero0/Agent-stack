/**
 * Story mode: the plan step; gate:plan-approve is in gates/plan-approve.ts. Spec: docs/specs/v04/SPEC.md, "Task mode" table, "Valid
 * plan", AC-12, AC-13, AC-14, AC-19, AC-20, AC-40, AC-45, AC-49, AC-52, AC-57, AC-68.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { RunError } from "../errors.js";
import { headSha } from "../git.js";
import { planPrompt } from "../prompts.js";
import { parsePlanOut } from "../schemas-parse.js";
import type { GateRecord, RunFile } from "../types.js";
import { judgeCall } from "./call.js";
import { resumeHint, type Ctx, type StepHandler } from "./context.js";
import { humanFeedback } from "./gates/common.js";
import { planApproveGate } from "./gates/plan-approve.js";
import { deletePlan, newPlanPath, parsePlan, planPath, planSha256, readSpec } from "./plan-file.js";
import { effectiveList } from "./plan-helpers.js";
import { checkReplan, leftoverPasses, newEntry, replanEntries, replanning, replanPrompt, type PlanEntry, type Replanning } from "./replan.js";
import { boundsFeedback, checkRole, guardRole, requireBranch, requireClean, undoGit, undoOutside, withFeedback, type RoleMark } from "./role-bounds.js";
import { PLANNER_WORKER, logMissingWorkers, plannerSection } from "./prompt-load.js";
import { lastCallOutput } from "./cycle/implement.js";
import { toLimit } from "./task-core.js";
import { readMapLines, scoutMapPath } from "./steps-scout.js";
import { proposalOf, stageOf } from "./spec-helpers.js";

const lastPlanGate = (run: RunFile): GateRecord | undefined => [...run.gates].reverse().find((g) => g.gate === "gate:plan-approve");

/** The last plan-approve decision, if it was a reject: the plan run answers its comment. */
function lastReject(run: RunFile): GateRecord | null {
  const last = lastPlanGate(run);
  return last?.decision === "reject" ? last : null;
}

/**
 * A plan file left by an interrupted plan call, kept for the gate when valid (with the needsHumanDecision of
 * a plan call newer than the last plan-approve decision, if any). The rejected plan itself (a kill between the
 * reject and its deletion: its sha256, or for a record without one an mtime not newer than the reject) and an
 * invalid one are deleted; guard-file blocks the role from rewriting an existing file.
 */
function keepLeftover(ctx: Ctx, stage: string, specMd: string, replan: Replanning | null): boolean {
  const dir = ctx.projectDir;
  const file = planPath(dir, stage);
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf8");
  const reject = lastReject(ctx.run);
  const rejected =
    reject !== null && (reject.planSha256 !== undefined ? reject.planSha256 === planSha256(text) : statSync(file).mtimeMs <= Date.parse(reject.at));
  // replan1: in replan only a plan file that passes the replan checks is kept; the old plan copy is never touched.
  const valid = replan === null ? typeof parsePlan(text, specMd) !== "string" : leftoverPasses(replan, stage, specMd, text);
  if (!rejected && valid) {
    const gate = lastPlanGate(ctx.run);
    const since = gate === undefined ? null : Date.parse(gate.at);
    ctx.run.humanDecisions.push(...(lastCallOutput(ctx, "plan", parsePlanOut, since)?.needsHumanDecision ?? []));
    return true;
  }
  deletePlan(dir, stage);
  return false;
}

/**
 * Writes the checked plan as `subtasks.json` (AC-12): the role has no write tool, since Claude Code guards `.claude/`.
 * In replan the entries are the done and deferred ones unchanged, then the new sub-tasks (replan1 AC-4).
 */
function writePlan(file: string, stage: string, entries: PlanEntry[]): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ stage, tasks: entries }, null, 2) + "\n");
}

/** The entries to write, or the problems: a fresh plan, or in replan the checks of the new sub-tasks (replan1 AC-11). */
function checkOutput(stage: string, specMd: string, replan: Replanning | null, tasks: unknown): { entries: PlanEntry[] } | { problems: string[] } {
  if (replan !== null) {
    const r = checkReplan(replan, stage, specMd, tasks);
    return "tasks" in r ? { entries: replanEntries(replan, r.tasks) } : r;
  }
  const plan = parsePlan(JSON.stringify({ stage, tasks }), specMd);
  return typeof plan === "string" ? { problems: [plan] } : { entries: plan.map(newEntry) };
}

/**
 * Runs the plan role, checks its tasks as a valid plan in bounds and writes them (AC-12). A violation is undone
 * and re-run once (AC-40, AC-45); a role that asks for a decision instead goes to gate:limit (AC-57). While the
 * replan marker is set, the role gets the replan block and returns only new sub-tasks (replan1 AC-4, AC-11); the
 * marker and the old plan copy stay after a failure, so `--resume` replans again.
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
  const replan = replanning(ctx, stage);
  if (keepLeftover(ctx, stage, specMd, replan)) return { type: "planned" };
  const mark: RoleMark = { head: headSha(dir), branch: run.branch };
  const reject = lastReject(run);
  logMissingWorkers(dir, ctx.progress, [PLANNER_WORKER]);
  const base = planPrompt(dir, {
    stage,
    title: proposalOf(run).stage.title,
    comment: reject?.comment ?? null,
    map: readMapLines(scoutMapPath(ctx)),
    // allow1 AC-13: the role writes each verify from the effective list; AC-9: it hears what the last plan had refused.
    allowed: effectiveList(ctx),
    refused: reject?.refused ?? [],
    ...(replan !== null ? { replan: replanPrompt(replan) } : {}),
    // ADR 0019: the hired planner's method, or one line when the worker is not installed.
    planner: plannerSection(dir),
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
    const plan = checkOutput(stage, specMd, replan, r.value.tasks);
    // The role returns `tasks` and never sees the file, so the error names its output (it was told not to write).
    if ("problems" in plan) problems.push(...plan.problems.map((p) => p.replace("the plan needs a non-empty tasks array", "your tasks output must be a non-empty array")));
    if (problems.length === 0 && "entries" in plan) {
      writePlan(newPlanPath(dir, stage), stage, plan.entries);
      run.humanDecisions.push(...r.value.needsHumanDecision);
      return { type: "planned" };
    }
    undoOutside(ctx, mark, outside);
    deletePlan(dir, stage);
    if ("problems" in plan && r.value.needsHumanDecision.length > 0) {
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

export const planHandlers = { plan: planStep, "gate:plan-approve": planApproveGate };
