/**
 * `run story --from-plan <stage>` (ADR 0016): the runner over the approved plan. It reads the spec and the plan that are
 * committed on HEAD, so the run starts at base-check with no planner step and no planner gate. The task cycle and the
 * steps after it are those of any story run.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { RunError } from "../../core/rules/errors.js";
import { branchExists, git, slugify } from "../../adapters/git/git.js";
import type { RunFile } from "../../core/types/types.js";
import { commandName } from "../../core/config/command.js";
import { newTask, type StartInput, type StartPlan } from "../../adapters/run/context.js";
import { trackedPlanPath } from "./plan-commit.js";
import { deletePlan, newPlanPath, parsePlan, specPath } from "../../adapters/run/plan-file.js";
import { oldPlanPath } from "./replan.js";
import { specBlob } from "./spec-change.js";

interface FromPlan {
  start: StartPlan;
  /** The run file fields the planner would have filled, and the record that the run came from a plan. */
  fields: Pick<RunFile, "description" | "stage" | "specApproved" | "proposal" | "fromPlan">;
  /** The committed plan file's text: the working copy is exactly it. */
  planText: string;
}

/** The text of a file committed on HEAD; a missing one says to plan first. */
function committed(dir: string, stage: string, path: string): string {
  const r = git(dir, ["cat-file", "blob", `HEAD:${path}`]);
  if (r.ok) return r.stdout;
  throw new RunError(
    `${path} is not committed on HEAD. Plan the story first: ${commandName()} run plan --stage ${stage} "<description>", merge its commit, then run this again.`,
    1
  );
}

/** The spec's first heading without the stage id in front, or the stage id: the story's title. */
function titleOf(specMd: string, stage: string): string {
  const heading = /^# +(.+)$/m.exec(specMd)?.[1]?.trim() ?? "";
  const prefix = new RegExp(`^${stage}(?![A-Za-z0-9])[\\s:.—–-]*`, "i");
  return heading.replace(prefix, "") || stage;
}

/**
 * In spec flow branch the run stays on the current branch. In spec flow merge it works on `<stage>-<slug>`, made from
 * HEAD, unless that branch is already checked out.
 */
function workBranch(input: StartInput, stage: string, title: string): string | null {
  if (input.cfg.specFlow === "branch") return null;
  const name = `${stage}-${slugify(title)}`;
  if (input.branch === name) return null;
  if (branchExists(input.projectDir, name)) {
    throw new RunError(`Branch ${name} already exists and this run did not create it. Switch to it (git switch ${name}), or delete it (git branch -d ${name}).`, 1);
  }
  return name;
}

/** Everything a run from a plan starts with, read before the run folder exists. */
export function readFromPlan(input: StartInput, stage: string): FromPlan {
  const { projectDir: dir, cfg } = input;
  // The id goes into paths and shell words: the same shape as at gate:answers.
  if (!/^[A-Za-z0-9]+$/.test(stage) || new RegExp(cfg.stagePattern).exec(`${stage}-x`)?.[1] !== stage) {
    throw new RunError(`--from-plan takes a stage id: letters then digits, like A1; got ${JSON.stringify(stage)}.`, 1);
  }
  const specMd = committed(dir, stage, specPath(cfg, stage));
  const planFile = trackedPlanPath(cfg, stage);
  const planText = committed(dir, stage, planFile);
  // The checks of a new plan: no gate:plan-approve follows that would show a hand edit of the plan.
  const tasks = parsePlan(planText, specMd);
  if (typeof tasks === "string") throw new RunError(`${planFile} on HEAD is not a valid plan: ${tasks}. Fix it and commit it, then run this again.`, 1);
  const title = titleOf(specMd, stage);
  return {
    start: { next: "base-check", tasks: tasks.map((t) => newTask(t.id)), newBranch: workBranch(input, stage, title), stagePrefill: null },
    fields: {
      description: title,
      stage,
      specApproved: specBlob(dir, specPath(cfg, stage)),
      // A replan inside the run takes the story's title from here, as after clarify.
      proposal: { questions: [], size: "story", stage: { id: stage, title } },
      fromPlan: true,
    },
    planText,
  };
}

/** Puts the committed plan at the working copy, where `.claude/bin/verify` records `passes`; old leftovers go. */
export function writeWorkingPlan(dir: string, stage: string, planText: string): void {
  const file = newPlanPath(dir, stage);
  deletePlan(dir, stage);
  rmSync(oldPlanPath(dir, stage), { force: true });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, planText);
}
