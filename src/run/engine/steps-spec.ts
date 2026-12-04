/**
 * Task mode: the spec step on `spec/<stage>`; gate:spec-merge and gate:spec-approve are in gates/. In spec flow
 * `branch`, the spec step runs on the run's branch. Spec: docs/specs/v04/SPEC.md, "Task mode" table, AC-8, AC-10,
 * AC-11, AC-40, AC-44, AC-47, AC-49, AC-52, AC-54, AC-55, AC-85, AC-87, AC-88.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../errors.js";
import { baseRef, branchExists, checkout, commitPaths, createBranch, currentBranch, dirtyPaths, git, headSha, normaliseHeader, restorePaths } from "../git.js";
import { specPrompt } from "../prompts.js";
import { parseClarify, parseSpecOut, type ClarifyOutput } from "../schemas.js";
import { writeRun } from "../store.js";
import type { GateRecord, RunConfig, RunFile } from "../types.js";
import { judgeCall } from "./call.js";
import { CommandRefused, driverCheck, resumeHint, type Ctx, type StepHandler } from "./context.js";
import { humanFeedback } from "./gates/common.js";
import { specApproveGate } from "./gates/spec-approve.js";
import { specMergeGate } from "./gates/spec-merge.js";
import { specPath, stageTmp } from "./plan-file.js";
import type { StepEvent } from "./transitions.js";
import { boundsFeedback, checkRole, guardRole, requireBranch, requireClean, undoGit, undoOutside, under, withFeedback, type RoleMark } from "./role-bounds.js";
import { toLimit } from "./task-core.js";
import { commandName } from "./command.js";
import { clearReviewFiles, writeReviewFiles } from "./spec-findings.js";
import { readMapLines, scoutMapPath } from "./steps-scout.js";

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
 * The spec role may change only `<specsDir>/<stage>/`, `<adrDir>/` and the glossary file (AC-8); all are
 * normalised by loadRunConfig. The glossary is in bounds so a shared word lands in the spec's own commit.
 */
export function specInBounds(cfg: RunConfig, stage: string): (path: string) => boolean {
  return (p) => under(p, `${cfg.specsDir}/${stage}`) || under(p, cfg.adrDir) || (cfg.glossary !== "" && p === cfg.glossary);
}

/**
 * `.claude/bin/trace --terms <stage>` after the spec role (AC-59): its output when it exits 1, else null. A
 * missing trace, or another exit code (2: no spec, which AC-44 reports), is no check.
 */
async function termsProblem(ctx: Ctx, stage: string): Promise<string | null> {
  const bin = join(ctx.projectDir, ".claude", "bin", "trace");
  if (!existsSync(bin)) return null;
  // The stage id passed AC-7 (letters and digits), so it is one shell word.
  const r = await driverCheck(ctx, `.claude/bin/trace --terms ${stage}`, "trace");
  return r.exit === 1 ? r.tail.trim() : null;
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

/** The newest gate:spec-approve record, if it is a reject (AC-87). */
export function lastSpecReject(run: RunFile): GateRecord | undefined {
  const g = [...run.gates].reverse().find((x) => x.gate === "gate:spec-approve");
  return g?.decision === "reject" ? g : undefined;
}

/** Runs the spec role on `spec/<stage>`, checks its bounds and commits the spec (AC-8, AC-40, AC-44). */
const specStep: StepHandler = async (ctx) => {
  const { run, cfg } = ctx;
  const dir = ctx.projectDir;
  const stage = stageOf(run);
  const title = proposalOf(run).stage.title;
  // AC-85: in spec flow branch the spec is committed on the run's own branch; no spec/<stage> is created.
  const branchFlow = run.specFlow === "branch";
  const name = branchFlow ? run.branch : `spec/${stage}`;
  const done: StepEvent = { type: branchFlow ? "spec-committed" : "spec-done" };
  const inBounds = specInBounds(cfg, stage);
  // AC-49: the undo below removes what is out of bounds, so nothing out of bounds may be there before the role.
  requireClean(dir, "before the spec role", inBounds);
  if (!branchFlow && !(currentBranch(dir) === name && run.createdBranches.includes(name))) {
    enterRunBranch(ctx, name, baseRef(dir, cfg.baseBranch));
  }
  run.branch = name;
  writeRun(dir, run);
  const header = normaliseHeader("docs", stage, `spec — ${title}`);
  // AC-55: a kill after the spec commit; the commit is not made again. After a spec-approve reject (AC-87) the
  // rejected spec commit has the same subject, so only a commit newer than the reject counts.
  const rejectedAt = lastSpecReject(run)?.head;
  if (git(dir, ["log", "-1", "--format=%s"]).stdout.trim() === header && (rejectedAt === undefined || headSha(dir) !== rejectedAt)) return done;

  // AC-52: the mark is the spec branch's HEAD, so the undo after the role cannot move another branch.
  requireBranch(ctx, name);
  const mark: RoleMark = { head: headSha(dir), branch: name };
  const file = specPath(cfg, stage);
  const base = specPrompt(dir, { stage, title, description: run.description, answers: run.answers, map: readMapLines(scoutMapPath(ctx)), budget: specBudget(run.size), stageFolder: stageTmp(stage) });
  const human = humanFeedback(run);
  let feedback: string | null = null;
  let last: string[] = [];
  for (let round = 0; round < 2; round++) {
    // AC-32: the denials of a call that is undone are dropped.
    const kept = run.humanDecisions.length;
    // F1: the findings and excerpts of an earlier spec attempt must not reach the spec-approve card.
    clearReviewFiles(dir, stage);
    const r = await guardRole(ctx, mark, () => judgeCall(ctx, "spec", (fb) => withFeedback(base, [human, feedback, fb]), parseSpecOut));
    if (r.kind === "fuse") {
      undoGit(ctx, mark);
      return toLimit(ctx, "fuse", "spec");
    }
    const { problems, outside } = checkRole(ctx, mark, inBounds);
    const missing = !existsSync(join(dir, file));
    if (missing) problems.push(`${file} does not exist; write the spec there`);
    else {
      let terms: string | null;
      try {
        terms = await termsProblem(ctx, stage);
      } catch (e) {
        // allow1 AC-10: a refused trace stops at gate:limit; a retry runs the spec step again on a tree it accepts.
        if (e instanceof CommandRefused) undoOutside(ctx, mark, outside);
        throw e;
      }
      if (terms !== null) problems.push(terms);
    }
    if (problems.length === 0) {
      const paths = dirtyPaths(dir).filter(inBounds);
      // AC-87: a re-run after a reject that left SPEC.md as it was commits nothing (a glossary or ADR edit
      // alone is undone); the card says so.
      if (branchFlow && rejectedAt !== undefined && !paths.includes(file)) {
        restorePaths(dir, "HEAD", paths);
        writeReviewFiles(dir, stage, r.value);
        run.humanDecisions.push(...r.value.needsHumanDecision);
        return done;
      }
      // review1 AC-2, AC-3: the accepted answer's review files go to the stage folder, which is not in bounds,
      // so the commit never holds them.
      writeReviewFiles(dir, stage, r.value);
      const c = commitPaths(dir, paths, header);
      if (!c.ok) {
        // AC-32: a resume re-runs the spec role, so this call's items would be shown twice.
        run.humanDecisions.length = kept;
        throw new RunError(`The spec commit was refused:\n${c.output.trim()}\nFix the cause and commit ${file} on ${name} as "${header}", then ${resumeHint(run.id)}.`, 1);
      }
      run.humanDecisions.push(...r.value.needsHumanDecision);
      return done;
    }
    undoOutside(ctx, mark, outside);
    if (missing && r.value.needsHumanDecision.length > 0) {
      // AC-57: the role asks instead of writing the spec; a blind re-run would ask again.
      run.humanDecisions.push(...r.value.needsHumanDecision);
      return toLimit(ctx, "decision", "spec");
    }
    run.humanDecisions.length = kept;
    last = problems;
    feedback = boundsFeedback("spec", problems);
    ctx.out(`spec: ${problems.join("; ")}.${round === 0 ? " Undone; running spec once more." : ""}`);
  }
  throw new RunError(`The spec role broke its bounds twice (${last.join("; ")}). The run stays at spec; ${resumeHint(run.id)} tries again.`, 1);
};

export const specHandlers = { spec: specStep, "gate:spec-merge": specMergeGate, "gate:spec-approve": specApproveGate };
