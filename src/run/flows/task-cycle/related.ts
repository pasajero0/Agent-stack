/**
 * The related step: `commands.related`, after the review passed or was skipped, right before the commit (Q1). It was
 * one of the checks; there it ran on every attempt, also on those the review then rejected, and it takes 10 to 20
 * minutes on widely imported files. The quality floor: no change is committed without a green related check; the only
 * related runs dropped are those on attempts the review rejects anyway.
 */
import type { CheckItem, Ctx, StepHandler } from "../../adapters/run/context.js";
import { cannotAnalyse, directImporters, relatedCommand, SHELL_FILE } from "../../blocks/check/related-files.js";
import { buildItems, taskOf, taskRelatedSources } from "../../blocks/check/task-core.js";
import { splitFileCommand } from "../../blocks/check/test-files.js";
import type { CycleRecord } from "../../core/types/types.js";
import { failCheck, partsItem, runCheckItems } from "./checks.js";

function say(ctx: Ctx, line: string): void {
  ctx.out(line);
  ctx.progress.line(line);
}

/** The `commands.related` commands for `files`, split to the allow-list limit (defect 149). */
function relatedCommands(related: string | undefined, files: string[]): string[] {
  return splitFileCommand((fs) => relatedCommand(related, fs), files);
}

/**
 * The commands for the test files that import a changed source file directly (several when split, defect 149). With
 * no such test there is none, and the progress log says why the check is skipped. When the imports cannot be analysed,
 * the commands are for the changed source files, and the log says why.
 */
function commandFor(ctx: Ctx, task: CycleRecord): string[] {
  const sources = taskRelatedSources(ctx, task);
  if (sources.length === 0) return [];
  const why = cannotAnalyse(ctx.projectDir, sources);
  if (why !== null) {
    say(ctx, `related check runs on the changed source files: ${why}`);
    return relatedCommands(ctx.cfg.commands.related, sources);
  }
  const cmds = relatedCommands(ctx.cfg.commands.related, directImporters(ctx.projectDir, sources, ctx.cfg.testGlobs));
  const how = sources.some((p) => SHELL_FILE.test(p)) ? "imports or names a changed source file" : "imports a changed source file directly";
  if (cmds.length === 0) say(ctx, `related check skipped: no test file ${how} (${sources.join(", ")})`);
  return cmds;
}

/** A red or hung related check fails the attempt like any check; the next one runs every step again. */
export const related: StepHandler = async (ctx, id) => {
  const task = taskOf(ctx, id);
  const cmds = commandFor(ctx, task);
  // The build again: a resume may come here with a dist/ older than the source.
  const items: CheckItem[] = cmds.length === 0 ? [] : [...buildItems(ctx), partsItem("related", cmds)];
  const { records, red } = await runCheckItems(ctx, task, items);
  // The records join those of the checks step, so the cards show the related check with them.
  task.checks = [...task.checks.filter((c) => !records.some((n) => n.cmd === c.cmd)), ...records];
  const handFix = ctx.run.handFix;
  delete ctx.run.handFix;
  return red.length > 0 ? failCheck(ctx, task, red, handFix) : { type: "commit" };
};
