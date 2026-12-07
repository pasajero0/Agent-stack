/**
 * The end of a `run plan` (ADR 0016, amendment 2026-12-07): the approved plan goes next to the spec, in git, and one
 * commit `docs(<stage>): spec and plan` holds both.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../errors.js";
import { baseRef, commitPaths, git, headSha, normaliseHeader, restorePaths, softReset } from "../git.js";
import type { RunConfig } from "../types-modules.js";
import { resumeHint, type Ctx } from "./context.js";
import { recordGate } from "./gates/common.js";
import { PLAN_FILE, planPath, type PlanSubtask } from "./plan-file.js";
import { approveReplan } from "./replan.js";
import { requireBranch, requireClean, under } from "./role-bounds.js";
import { specInBounds } from "./spec-helpers.js";
import type { StepEvent } from "./transitions.js";

/** Where the approved plan is tracked: next to SPEC.md. */
export const trackedPlanPath = (cfg: RunConfig, stage: string): string => `${cfg.specsDir}/${stage}/${PLAN_FILE}`;

const planHeader = (stage: string): string => normaliseHeader("docs", stage, "spec and plan");

const lines = (out: string): string[] => out.split("\0").filter((l) => l !== "");

/**
 * The commit below the spec commits at HEAD that the one commit may take in; HEAD when there is none. Such a commit is
 * a `docs(<stage>): …` commit of the spec's paths only, with one parent, that is neither on the base ref nor on a
 * remote: history that others may have is never rewritten.
 */
function belowSpecCommits(ctx: Ctx, stage: string): string {
  const { projectDir: dir, cfg } = ctx;
  const base = baseRef(dir, cfg.baseBranch);
  const own = specInBounds(cfg, stage);
  const folder = `${cfg.specsDir}/${stage}`;
  let at = headSha(dir);
  for (;;) {
    const [parents = "", subject = ""] = git(dir, ["log", "-1", "--format=%P%x00%s", at]).stdout.trim().split("\0");
    if (!subject.startsWith(`docs(${stage.toLowerCase()}): `) || parents === "" || parents.includes(" ")) return at;
    if (git(dir, ["merge-base", "--is-ancestor", at, base]).ok) return at;
    if (git(dir, ["for-each-ref", "--count=1", "--contains", at, "refs/remotes"]).stdout.trim() !== "") return at;
    const paths = lines(git(dir, ["diff", "--name-only", "--no-renames", "-z", parents, at]).stdout);
    if (!paths.every(own) || !paths.some((p) => under(p, folder))) return at;
    at = parents;
  }
}

/**
 * Writes the plan next to the spec and commits it with the spec in one commit. In spec flow branch the spec step has
 * already committed the spec on this branch, so those commits become part of the one commit. A spec that is merged
 * (spec flow merge) or pushed stays as it is, and the commit adds the plan only. A refused commit puts HEAD, the
 * index and the tree back.
 */
function commitSpecAndPlan(ctx: Ctx, stage: string): void {
  const { run, projectDir: dir } = ctx;
  const tracked = trackedPlanPath(ctx.cfg, stage);
  const header = planHeader(stage);
  const text = readFileSync(planPath(dir, stage), "utf8");
  // A kill after the commit: it is not made again.
  if (git(dir, ["log", "-1", "--format=%s"]).stdout.trim() === header && git(dir, ["show", `HEAD:${tracked}`]).stdout === text) return;
  const head = headSha(dir);
  const below = belowSpecCommits(ctx, stage);
  const spec = below === head ? [] : lines(git(dir, ["diff", "--name-only", "--no-renames", "-z", below, head]).stdout);
  writeFileSync(join(dir, tracked), text);
  softReset(dir, below);
  const c = commitPaths(dir, [...spec, tracked], header);
  if (!c.ok) {
    softReset(dir, head);
    restorePaths(dir, "HEAD", [tracked]);
    throw new RunError(`The commit of the spec and the plan was refused:\n${c.output.trim()}\nFix the cause, then ${resumeHint(run.id)}.`, 1);
  }
  run.baseCommit = below;
}

/**
 * `a` at gate:plan-approve in plan mode: the commit, then the run ends with no task. A refused commit takes the gate
 * record back, so the gate waits again.
 */
export function approvePlanOnly(ctx: Ctx, stage: string, tasks: PlanSubtask[]): StepEvent {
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
