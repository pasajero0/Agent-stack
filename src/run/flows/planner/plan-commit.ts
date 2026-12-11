/**
 * The end of a `run plan` (ADR 0016, amendment 2026-12-07): the approved plan goes next to the spec, in git, and one
 * commit `docs(<stage>): spec and plan` holds both. The task brief of a task run gets its own commit
 * `docs(task): plan for <run-id>` here too (taskplan1 AC-6).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../../core/rules/errors.js";
import { baseRef, commitPaths, git, headSha, normaliseHeader, restorePaths, softReset } from "../../adapters/git/git.js";
import type { RunConfig } from "../../core/types/types-modules.js";
import { resumeHint, type Ctx } from "../../adapters/run/context.js";
import { PLAN_FILE, planPath } from "../../adapters/run/plan-file.js";
import { under } from "../../blocks/role/role-bounds.js";
import { specInBounds } from "./spec-helpers.js";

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
export function commitSpecAndPlan(ctx: Ctx, stage: string): void {
  const { run, projectDir: dir } = ctx;
  const tracked = trackedPlanPath(ctx.cfg, stage);
  const header = planHeader(stage);
  const text = readFileSync(planPath(dir, stage), "utf8");
  // A kill after the commit: it is not made again. `git` does not trim stdout, so the blob is compared exactly.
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
 * Commits only the brief file `path` as `docs(task): plan for <run-id>` and returns the commit hash (taskplan1 AC-6).
 * A refused commit puts HEAD and the index back, keeps the file on disk and stops at the step with the resume hint.
 */
export function commitBrief(ctx: Ctx, path: string): string {
  const { run, projectDir: dir } = ctx;
  const head = headSha(dir);
  const c = commitPaths(dir, [path], normaliseHeader("docs", "task", `plan for ${run.id}`));
  if (c.ok && c.sha !== null) return c.sha;
  softReset(dir, head);
  git(dir, ["reset", "-q", "--", path]);
  throw new RunError(`The commit of the task brief ${path} was refused:\n${c.output.trim()}\nFix the cause, then ${resumeHint(run.id)}.`, 1);
}
