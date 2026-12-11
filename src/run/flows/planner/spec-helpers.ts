/**
 * Helpers the spec step and the spec gates share; this module imports no step file, so a gate imports it without
 * a cycle. Spec: docs/specs/v04/SPEC.md, AC-54, AC-55, AC-87.
 */
import { branchExists, checkout, createBranch, currentBranch } from "../../adapters/git/git.js";
import { RunError } from "../../core/rules/errors.js";
import type { ClarifyOutput } from "../../core/rules/schemas.js";
import { parseClarify } from "../../core/rules/schemas-parse.js";
import type { GateRecord, RunFile } from "../../core/types/types.js";
import { resumeHint, type Ctx } from "../../adapters/run/context.js";
import type { RunConfig } from "../../core/types/types-modules.js";
import { requireClean, under } from "../../blocks/role/role-bounds.js";
import { commandName } from "../../core/config/command.js";

/**
 * The spec size budget by the size confirmed at gate:answers. Why: run r-20261130-004515 (a task the human called
 * small) got a spec of 584 lines and 23 criteria, then a plan of 10 tasks; run r-20261129-131311 got 637 lines and
 * 34 criteria. The budget is soft: the driver never refuses a run for size; the spec-approve card shows it.
 */
export const SPEC_BUDGET = {
  task: { lines: 150, criteria: 8 },
  story: { lines: 300, criteria: 15 },
} as const;

/** The budget for a confirmed size; an epic or an unknown size has the story budget. */
export function specBudget(size: RunFile["size"]): { size: "task" | "story"; lines: number; criteria: number } {
  const s = size === "task" ? "task" : "story";
  return { size: s, ...SPEC_BUDGET[s] };
}

/** The reason line the spec role writes when it goes over the budget: `Over budget: <why>`. */
export const overBudgetReason = (md: string): string | null => {
  const m = /^Over budget:[ \t]*(.*)$/m.exec(md);
  return m === null ? null : (m[1] ?? "").trim();
};

/** The stored clarify output; a run file without a valid one cannot go on. */
export function proposalOf(run: RunFile): ClarifyOutput {
  const p = parseClarify(run.proposal);
  if (typeof p === "string") throw new RunError(`Run ${run.id} has no valid clarify proposal (${p}); cancel it: ${commandName()} run --cancel ${run.id}.`, 1);
  return p;
}

export function stageOf(run: RunFile): string {
  if (run.stage === null) throw new RunError(`Run ${run.id} has no confirmed stage id; cancel it: ${commandName()} run --cancel ${run.id}.`, 1);
  return run.stage;
}

/**
 * A branch this run creates from `from`: created on a clean tree, or checked out when this run already made
 * it (AC-55). One that exists and is not the run's is refused (AC-54).
 */
export function enterRunBranch(ctx: Ctx, name: string, from: string): "created" | "existing" {
  const { run } = ctx;
  const dir = ctx.projectDir;
  if (branchExists(dir, name)) {
    if (!run.createdBranches.includes(name)) {
      throw new RunError(`Branch ${name} already exists and this run did not create it. Delete or rename it (git branch -m ${name} <new name>), then ${resumeHint(run.id)}.`, 1);
    }
    if (currentBranch(dir) !== name) checkout(dir, name);
    return "existing";
  }
  requireClean(dir, `before creating ${name}`);
  createBranch(dir, name, from);
  run.createdBranches.push(name);
  return "created";
}

/**
 * The spec role may change only `<specsDir>/<stage>/`, `<adrDir>/` and the glossary file (AC-8); all are
 * normalised by loadRunConfig. The glossary is in bounds so a shared word lands in the spec's own commit.
 */
export function specInBounds(cfg: RunConfig, stage: string): (path: string) => boolean {
  return (p) => under(p, `${cfg.specsDir}/${stage}`) || under(p, cfg.adrDir) || (cfg.glossary !== "" && p === cfg.glossary);
}

/** The newest gate:spec-approve record, if it is a reject (AC-87). */
export function lastSpecReject(run: RunFile): GateRecord | undefined {
  const g = [...run.gates].reverse().find((x) => x.gate === "gate:spec-approve");
  return g?.decision === "reject" ? g : undefined;
}
