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
import { earlierGreenRun, headTree, noteGreen } from "./test-files.js";
import { timedOutError } from "./task-core.js";
import type { StepKind } from "./transitions.js";

/**
 * Runs `test` on the clean tree before any change; red is exit 1 with `next` kept (AC-15, AC-24, AC-41). A
 * change made while gate:plan-approve waited is refused here, so it does not slip into the first task's diff.
 */
const baseCheck: StepHandler = async (ctx) => {
  requireClean(ctx.projectDir, "before base-check");
  // Q1: an earlier run saw this very test command green on this very tree, so it does not run again. Quality floor:
  // a reused result is for the identical tree and command, so nothing that could change the result is skipped.
  const tree = headTree(ctx.projectDir);
  const earlier = earlierGreenRun(ctx.projectDir, ctx.run.id, tree, ctx.cfg.commands.test);
  if (earlier !== null) {
    const line = `base-check: skipped; it reuses the green run of commands.test on this tree from run ${earlier}`;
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
