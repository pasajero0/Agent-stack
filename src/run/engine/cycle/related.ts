/**
 * The related step: `commands.related`, after the review passed or was skipped, right before the commit (Q1). It was
 * one of the checks; there it ran on every attempt, also on those the review then rejected, and it takes 10 to 20
 * minutes on widely imported files. The quality floor: no change is committed without a green related check; the only
 * related runs dropped are those on attempts the review rejects anyway.
 */
import { needsBuild } from "../../stale-build.js";
import type { CheckItem, StepHandler } from "../context.js";
import { taskOf, taskRelatedCommand } from "../task-core.js";
import { failCheck, runCheckItems } from "./checks.js";

/** A red or hung related check fails the attempt like any check; the next one runs every step again. */
export const related: StepHandler = async (ctx, id) => {
  const task = taskOf(ctx, id);
  const cmd = taskRelatedCommand(ctx, task);
  const items: CheckItem[] = [];
  if (cmd !== "") {
    // Defect 122: a resume may come here with a dist/ older than the source.
    if (needsBuild(ctx.projectDir)) items.push({ label: "build", cmd: "pnpm build" });
    items.push({ label: "related", cmd });
  }
  const { records, red } = await runCheckItems(ctx, task, items);
  // The records join those of the checks step, so the cards show the related check with them.
  task.checks = [...task.checks.filter((c) => !records.some((n) => n.cmd === c.cmd)), ...records];
  const handFix = ctx.run.handFix;
  delete ctx.run.handFix;
  return red.length > 0 ? failCheck(ctx, task, red, handFix) : { type: "commit" };
};
