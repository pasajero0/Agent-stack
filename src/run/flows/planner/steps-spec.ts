/**
 * Story mode: the spec step on `spec/<stage>`; gate:spec-merge and gate:spec-approve are in gates/. In spec flow
 * `branch`, the spec step runs on the run's branch. Spec: docs/specs/v04/SPEC.md, "Task mode" table, AC-8, AC-10,
 * AC-11, AC-40, AC-44, AC-47, AC-49, AC-52, AC-54, AC-55, AC-85, AC-87, AC-88.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../../core/rules/errors.js";
import { baseRef, commitPaths, currentBranch, dirtyPaths, git, headSha, normaliseHeader, restorePaths } from "../../adapters/git/git.js";
import { specPrompt } from "../../adapters/prompts/prompts.js";
import { parseSpecOut } from "../../core/rules/schemas-parse.js";
import type { SpecOutput as SpecOut } from "../../core/rules/schemas.js";
import { writeRun } from "../../core/run-file/store.js";
import { judgeCall } from "../../blocks/role/call.js";
import { resumeHint, type Ctx, type StepHandler } from "../../adapters/run/context.js";
import { CommandRefused, driverCheck } from "../../blocks/check/driver-check.js";
import { humanFeedback } from "../../blocks/gate/common.js";
import { specApproveGate } from "../gates/spec-approve.js";
import { specMergeGate } from "../gates/spec-merge.js";
import { specPath, stageTmp } from "../../adapters/run/plan-file.js";
import type { StepEvent } from "../../core/rules/transitions.js";
import { boundedRole, requireBranch, requireClean, undoOutside, withFeedback, type RoleMark } from "../../blocks/role/role-bounds.js";
import { clearReviewFiles, writeReviewFiles } from "./spec-findings.js";
import { enterRunBranch, lastSpecReject, proposalOf, specBudget, specInBounds, stageOf } from "./spec-helpers.js";
import { readMapLines, scoutMapPath } from "./steps-scout.js";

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
  return boundedRole<SpecOut>(ctx, {
    role: "spec",
    mark,
    inBounds,
    // F1: the findings and excerpts of an earlier spec attempt must not reach the spec-approve card.
    before: () => clearReviewFiles(dir, stage),
    call: (fb) => judgeCall(ctx, "spec", (f) => withFeedback(base, [human, fb, f]), parseSpecOut),
    decisions: (v) => v.needsHumanDecision,
    check: async (_v, found) => {
      const missing = !existsSync(join(dir, file));
      if (missing) found.problems.push(`${file} does not exist; write the spec there`);
      else {
        let terms: string | null;
        try {
          terms = await termsProblem(ctx, stage);
        } catch (e) {
          // allow1 AC-10: a refused trace stops at gate:limit; a retry runs the spec step again on a tree it accepts.
          if (e instanceof CommandRefused) undoOutside(ctx, mark, found.outside);
          throw e;
        }
        if (terms !== null) found.problems.push(terms);
      }
      return { asks: missing };
    },
    accept: (value, kept) => {
      const paths = dirtyPaths(dir).filter(inBounds);
      // AC-87: a re-run after a reject that left SPEC.md as it was commits nothing (a glossary or ADR edit
      // alone is undone); the card says so.
      if (branchFlow && rejectedAt !== undefined && !paths.includes(file)) {
        restorePaths(dir, "HEAD", paths);
        writeReviewFiles(dir, stage, value);
        run.humanDecisions.push(...value.needsHumanDecision);
        return done;
      }
      // review1 AC-2, AC-3: the accepted answer's review files go to the stage folder, which is not in bounds,
      // so the commit never holds them.
      writeReviewFiles(dir, stage, value);
      const c = commitPaths(dir, paths, header);
      if (!c.ok) {
        // AC-32: a resume re-runs the spec role, so this call's items would be shown twice.
        run.humanDecisions.length = kept;
        throw new RunError(`The spec commit was refused:\n${c.output.trim()}\nFix the cause and commit ${file} on ${name} as "${header}", then ${resumeHint(run.id)}.`, 1);
      }
      run.humanDecisions.push(...value.needsHumanDecision);
      return done;
    },
    finalText: (last) => `The spec role broke its bounds twice (${last.join("; ")}). The run stays at spec; ${resumeHint(run.id)} tries again.`,
  });
};

export const specHandlers = { spec: specStep, "gate:spec-merge": specMergeGate, "gate:spec-approve": specApproveGate };
