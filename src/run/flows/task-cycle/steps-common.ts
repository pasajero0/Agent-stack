/**
 * Steps both modes share: base-check here, and the registry of the task steps. Spec: docs/specs/v04/SPEC.md,
 * AC-15, AC-24, AC-41. The steps live in cycle/; their helpers in task-core.ts.
 */
import { failingText, type CheckRun } from "../../blocks/check/checks.js";
import { RunError } from "../../core/rules/errors.js";
import { resumeHint, type Ctx, type StepHandler } from "../../adapters/run/context.js";
import { runCheckStep, type CheckNote } from "../../blocks/check/driver-check.js";
import { settleLoad } from "../../adapters/load/load-guard.js";
import { requireClean } from "../../blocks/role/role-bounds.js";
import { checks } from "./checks.js";
import { related } from "./related.js";
import { commit } from "./commit.js";
import { implement } from "./implement.js";
import { review } from "./review.js";
import { earlierGreenRun, headTree, noteGreen } from "../../blocks/check/test-files.js";
import type { StepEvent, StepKind } from "../../core/rules/transitions.js";

/** One run of `test` for base-check: an abort or a check past its limit ends the step; the failing lines are logged. */
async function runBase(ctx: Ctx, note: CheckNote = {}): Promise<CheckRun> {
  const r = await runCheckStep(ctx, ctx.cfg.commands.test, "commands.test", {
    note,
    onTimeout: { throw: "base-check", extra: note.rerun ? "The base check was rerun after timeouts." : "" },
  });
  // A flaky test can be green on the next run, so its name is kept now: in progress.log.
  for (const line of r.failing?.split("\n") ?? []) ctx.progress.line(line);
  return r;
}

/** A green base: a task run goes to its plan step (the task brief, taskplan1 AC-5); a story run to its first task. */
const green = (ctx: Ctx): StepEvent => (ctx.run.mode === "task" ? { type: "brief" } : { type: "green", task: ctx.mode.firstTask(ctx) });

/**
 * Runs `test` on the clean tree before any change; red is exit 1 with `next` kept (AC-15, AC-24, AC-41). A
 * change made while gate:plan-approve waited is refused here, so it does not slip into the first task's diff.
 */
const baseCheck: StepHandler = async (ctx) => {
  requireClean(ctx.projectDir, "before base-check");
  // Q1: an earlier run saw this very test command green on this very tree, so it does not run again. Quality floor:
  // a green is reused for the identical tree, or for a tree that differs only in GENERATED_DATA files
  // (docs/metrics/*.csv), and for the same command, so nothing that could change the result is skipped.
  const tree = headTree(ctx.projectDir);
  const reason: { generatedOnly?: boolean } = {};
  const earlier = earlierGreenRun(ctx.projectDir, ctx.run.id, tree, ctx.cfg.commands.test, reason);
  if (earlier !== null) {
    const line = reason.generatedOnly
      ? `base-check: skipped; it reuses the green run of commands.test from run ${earlier}: only generated metrics tables changed`
      : `base-check: skipped; it reuses the green run of commands.test on this tree from run ${earlier}`;
    ctx.out(line);
    ctx.progress.line(line);
    noteGreen(ctx.run, tree, ctx.cfg.commands.test);
    return green(ctx);
  }
  let r = await runBase(ctx);
  // Defect 134: test time limits alone mostly mean a loaded machine, so one more run decides. No attempt is counted.
  const rerun = r.timeoutsOnly === true;
  if (rerun) {
    const line = "base-check: every failed test hit a time limit (Test timed out); it runs once more";
    ctx.out(line);
    ctx.progress.line(line);
    const stop = await settleLoad(ctx);
    if (stop !== null) return stop;
    r = await runBase(ctx, { rerun });
  }
  if (!r.skipped && r.exit !== 0) {
    const output = r.failing ? failingText(r.failing, r.tail) : r.tail;
    const again = rerun ? " It was rerun once, because the first red had only test time limits." : "";
    throw new RunError(
      `base-check: \`${r.cmd}\` exited ${r.exit} before any change, so the base is red.${again} Fix the base, then ${resumeHint(ctx.run.id)}.\n${output}`,
      1
    );
  }
  // Q1: a tree no task changes (an empty run) is not tested again at gate:measure.
  if (!r.skipped) noteGreen(ctx.run, tree, r.cmd);
  return green(ctx);
};

export const commonHandlers: Partial<Record<StepKind, StepHandler>> = {
  "base-check": baseCheck,
  implement,
  checks,
  review,
  related,
  commit,
};
