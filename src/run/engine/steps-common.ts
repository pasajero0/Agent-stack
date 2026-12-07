/**
 * Steps both modes share: base-check here, and the registry of the task steps. Spec: docs/specs/v04/SPEC.md,
 * AC-15, AC-24, AC-41. The steps live in cycle/; their helpers in task-core.ts.
 */
import { failingText } from "../checks.js";
import { RunError } from "../errors.js";
import { Interrupted, resumeHint, type StepHandler } from "./context.js";
import { driverCheck } from "./driver-check.js";
import { requireClean } from "./role-bounds.js";
import { checks } from "./cycle/checks.js";
import { related } from "./cycle/related.js";
import { commit } from "./cycle/commit.js";
import { implement } from "./cycle/implement.js";
import { review } from "./cycle/review.js";
import { headTree, lastGreen, noteGreen } from "./test-files.js";
import { timedOutError } from "./task-core.js";
import type { StepKind } from "./transitions.js";

/**
 * Runs `test` on the clean tree before any change; red is exit 1 with `next` kept (AC-15, AC-24, AC-41). A
 * change made while gate:plan-approve waited is refused here, so it does not slip into the first task's diff.
 */
const baseCheck: StepHandler = async (ctx) => {
  requireClean(ctx.projectDir, "before base-check");
  // Q1: the last finished run found this very tree green at gate:measure with this very test command, so it does not run again.
  const tree = headTree(ctx.projectDir);
  const green = lastGreen(ctx.projectDir, ctx.run.id);
  if (tree !== null && ctx.cfg.commands.test.trim() !== "" && green?.tree === tree && green.cmd === ctx.cfg.commands.test) {
    const line = "base-check: skipped; gate:measure of the last finished run found this tree green";
    ctx.out(line);
    ctx.progress.line(line);
    noteGreen(ctx.run, tree, ctx.cfg.commands.test);
    return { type: "green", task: ctx.mode.firstTask(ctx) };
  }
  const r = await driverCheck(ctx, ctx.cfg.commands.test, "commands.test");
  if (r.aborted) throw new Interrupted();
  if (r.timedOut) throw timedOutError(ctx, "base-check", r);
  if (!r.skipped && r.exit !== 0) {
    // A flaky test can be green on the next run, so its name is kept now: in the message and in progress.log.
    for (const line of r.failing?.split("\n") ?? []) ctx.progress.line(line);
    const output = r.failing ? failingText(r.failing, r.tail) : r.tail;
    throw new RunError(
      `base-check: \`${r.cmd}\` exited ${r.exit} before any change, so the base is red. Fix the base, then ${resumeHint(ctx.run.id)}.\n${output}`,
      1
    );
  }
  // Q1: a tree no task changes (an empty run) is not tested again at gate:measure.
  if (!r.skipped) noteGreen(ctx.run, tree, r.cmd);
  return { type: "green", task: ctx.mode.firstTask(ctx) };
};

export const commonHandlers: Partial<Record<StepKind, StepHandler>> = {
  "base-check": baseCheck,
  implement,
  checks,
  review,
  related,
  commit,
};
