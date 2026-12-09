/**
 * The related step: `commands.related`, after the review passed or was skipped, right before the commit (Q1). It was
 * one of the checks; there it ran on every attempt, also on those the review then rejected, and it takes 10 to 20
 * minutes on widely imported files. The quality floor: no change is committed without a green related check; the only
 * related runs dropped are those on attempts the review rejects anyway.
 */
import type { CheckItem, Ctx, StepHandler } from "../context.js";
import { cannotAnalyse, directImporters, relatedCommand, SHELL_FILE } from "../related-files.js";
import { buildItems, taskOf, taskRelatedSources } from "../task-core.js";
import type { CycleRecord } from "../../types.js";
import { failCheck, runCheckItems } from "./checks.js";

function say(ctx: Ctx, line: string): void {
  ctx.out(line);
  ctx.progress.line(line);
}

/**
 * The command for the test files that import a changed source file directly. With no such test it is "", and the
 * progress log says why the check is skipped. When the imports cannot be analysed, the command is for the changed
 * source files, and the log says why.
 */
function commandFor(ctx: Ctx, task: CycleRecord): string {
  const sources = taskRelatedSources(ctx, task);
  if (sources.length === 0) return "";
  const why = cannotAnalyse(ctx.projectDir, sources);
  if (why !== null) {
    say(ctx, `related check runs on the changed source files: ${why}`);
    return relatedCommand(ctx.cfg.commands.related, sources);
  }
  const cmd = relatedCommand(ctx.cfg.commands.related, directImporters(ctx.projectDir, sources, ctx.cfg.testGlobs));
  const how = sources.some((p) => SHELL_FILE.test(p)) ? "imports or names a changed source file" : "imports a changed source file directly";
  if (cmd === "") say(ctx, `related check skipped: no test file ${how} (${sources.join(", ")})`);
  return cmd;
}

/** A red or hung related check fails the attempt like any check; the next one runs every step again. */
export const related: StepHandler = async (ctx, id) => {
  const task = taskOf(ctx, id);
  const cmd = commandFor(ctx, task);
  // The build again: a resume may come here with a dist/ older than the source.
  const items: CheckItem[] = cmd === "" ? [] : [...buildItems(ctx), { label: "related", cmd }];
  const { records, red } = await runCheckItems(ctx, task, items);
  // The records join those of the checks step, so the cards show the related check with them.
  task.checks = [...task.checks.filter((c) => !records.some((n) => n.cmd === c.cmd)), ...records];
  const handFix = ctx.run.handFix;
  delete ctx.run.handFix;
  return red.length > 0 ? failCheck(ctx, task, red, handFix) : { type: "commit" };
};
