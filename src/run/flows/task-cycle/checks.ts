/**
 * The checks step. Spec: docs/specs/v04/SPEC.md, AC-19, AC-25, AC-33, AC-60, AC-66; docs/specs/cycle1/SPEC.md
 * (cycle1).
 */
import { failingText, verifyFailing, verifyTail, type CheckRun } from "../../blocks/check/checks.js";
import { headSha } from "../../adapters/git/git.js";
import { parseImplement } from "../../core/rules/schemas-parse.js";
import { type CheckItem, type Ctx, type StepHandler } from "../../adapters/run/context.js";
import { checkName, runCheckParts, runCheckStep } from "../../blocks/check/driver-check.js";
import { splitListed } from "../../blocks/check/frozen.js";
import { cutTarget } from "../../adapters/claude/stream-lines.js";
import { finishReplaceVerify } from "./replace-verify.js";
import { changedTestFiles, failingTestFiles, noteGreen, testFileCommand, testFileCommands, testFileTargets, workTree } from "../../blocks/check/test-files.js";
import { baseOf, buildItems, dropVerifyLock,lintItems, taskOf, taskRelatedSources, timeoutWhy } from "../../blocks/check/task-core.js";
import { toLimit } from "../../core/rules/to-limit.js";
import { newChanges, newPassedChanges, pinnedTitles, testChangesText } from "../../blocks/check/task-changes.js";
import { taskNext, type StepEvent } from "../../core/rules/transitions.js";
import type { CheckResult, CycleRecord, LimitReason } from "../../core/types/types.js";
import { lastCallOutput } from "./implement.js";
import { failAttempt } from "./retry.js";
import { stageSpec } from "./review.js";
import { reviewPlan } from "./review-rule.js";

/** Defect 60: the failing lines come from the whole output (the whole verify.log for a task's verify), the tail as before. */
function checkFeedback(ctx: Ctx, item: CheckItem, r: CheckRun): string {
  const stage = ctx.run.stage;
  const logTail = item.label === "verify" && stage ? verifyTail(ctx.projectDir, stage) : "";
  const tail = logTail || r.tail;
  const failing = logTail && stage ? verifyFailing(ctx.projectDir, stage) : (r.failing ?? "");
  const head = `Check failed: \`${r.cmd}\` exited ${r.exit}.`;
  if (failing === "") return `${head} Last lines of its output:\n${tail}`;
  return `${head}\n${failingText(failing, tail)}`;
}

/**
 * Defect 56: how many times a red check runs again before it counts as red. A constant, no config key.
 * What this can hide: a test that the task itself made unstable can pass on the second run. That is why
 * each check that was green only on its rerun keeps its first exit and is shown at gate:accept.
 */
const CHECK_RERUNS = 1;

/** A red check is run again; a skipped command, a timeout and an abort never are (defect 56). */
export function needsRerun(r: CheckRun): boolean {
  return !r.skipped && !r.timedOut && !r.aborted && r.exit !== 0;
}

/** Defect 149: one check item for the commands of a split file command; `cmd` is the only command, or the parts joined. */
export function partsItem(label: CheckItem["label"], cmds: string[]): CheckItem {
  return cmds.length > 1 ? { label, cmd: cmds.join(" ; "), parts: cmds } : { label, cmd: cmds[0] ?? "" };
}

/** What a refused check item is called on the gate:limit card (allow1). */
function whatOf(item: CheckItem, taskId: string): string {
  if (item.label === "build") return "the driver's command";
  if (item.label === "verify") return `${taskId} verify`;
  if (item.label === "test-files") return "commands.testFile";
  if (item.label === "related") return "commands.related";
  return item.label === "test" ?"commands.test" : "commands.lint";
}

/**
 * Q1: the command a red check reruns. Only commands.test (the `test` item) is narrowed: with commands.testFile and
 * failing test files in the red output, the rerun runs only those files. A task's verify reruns whole, because its
 * output names the files of its own command, and a narrowed run would drop the rest of it (a typecheck, a `-t`
 * filter, the verify script). The other items are already narrow.
 */
function rerunCommand(ctx: Ctx, item: CheckItem, r: CheckRun): string {
  if (item.label !== "test") return item.cmd;
  const narrowed = testFileCommand(ctx.cfg.commands.testFile, failingTestFiles(ctx.projectDir, r.failing, ctx.cfg.testGlobs));
  return narrowed === "" ? item.cmd : narrowed;
}

/**
 * Runs one check; a red run is run again up to CHECK_RERUNS times, and the last run decides. A refused command
 * throws before it runs, so it is never rerun (allow1 AC-10).
 */
async function runItem(ctx: Ctx, item: CheckItem, what: string, number: number, count: number): Promise<CheckRun> {
  const cmd = item.cmd;
  // Defect 149: a split file command runs part after part; a rerun runs all its parts again.
  const parts = item.parts !== undefined && item.parts.length > 1 ? item.parts : null;
  let r = parts
    ? await runCheckParts(ctx, parts, what, { note: { number, count }, onTimeout: "keep" })
    : await runCheckStep(ctx, cmd, what, { note: { number, count }, onTimeout: "keep" });
  const firstExit = r.exit;
  for (let n = 0; n < CHECK_RERUNS && needsRerun(r); n++) {
    const opts = { note: { number, count, rerun: true }, onTimeout: "keep" as const };
    const again = parts
      ? await runCheckParts(ctx, parts, what, opts)
      : await runCheckStep(ctx, rerunCommand(ctx, item, r), what, opts);
    // The record keeps the command as it was given.
    r = { ...again, cmd };
  }
  // Exit 0 after a non-zero first exit: only a rerun turned it green.
  return firstExit !== 0 && r.exit === 0 ? { ...r, firstExit } : r;
}

/** Q1: one line for each command after the first red check; `last` is the number of that check. */
function sayNotRun(ctx: Ctx, rest: readonly CheckItem[], last: number, count: number): void {
  rest
    .filter((item) => item.cmd.trim() !== "")
    .forEach((item, i) => {
      const line = `${checkName({ number: last + i + 1, count })}: not run · ${cutTarget(item.cmd)}`;
      ctx.out(line);
      ctx.progress.line(line);
    });
}

/**
 * Runs the commands in their order up to the first red one and returns what the task records of them, with the
 * feedback of the red one (none when all are green). The checks step and the related step share it.
 */
export async function runCheckItems(ctx: Ctx, task: CycleRecord, items: CheckItem[]): Promise<{ records: CheckResult[]; red: string[] }> {
  const runs: CheckRun[] = [];
  // Q1: the tree the checks run on; a check that changes a file leaves no tree to mark green.
  const tree = workTree(ctx.projectDir);
  // Q1 AC-78: the number and the count of the lines are of the commands that run; an empty one is skipped.
  const count = items.filter((it) => it.cmd.trim() !== "").length;
  let number = 0;
  for (const item of items) {
    if (item.cmd.trim() !== "") number += 1;
    const r = await runItem(ctx, item, whatOf(item, task.id), number, count);
    runs.push(r);
    // Q1: a task check that timed out is red like any other: the lock is dropped, the attempt fails, and the next
    // attempt hears of it.
    if (r.timedOut) dropVerifyLock(ctx, r);
    // Q1: the first red check ends the checks; the rest would only run on a tree that is already red.
    if (r.timedOut || (!r.skipped && r.exit !== 0)) {
      sayNotRun(ctx, items.slice(runs.length), number, count);
      break;
    }
  }
  const records: CheckResult[] = runs.map((r, i) => ({
    cmd: r.cmd.trim() === "" ? `(empty ${items[i]?.label ?? "check"} command)` : r.cmd,
    exit: r.exit,
    skipped: r.skipped,
    ...(r.firstExit === undefined ? {} : { firstExit: r.firstExit }),
  }));
  // Q1: a command green on its first run is marked green on the tree the checks ran on. gate:measure skips it only
  // when the commit tree is that same tree.
  if (tree !== null && workTree(ctx.projectDir) === tree) {
    for (const c of records) if (!c.skipped && c.exit === 0 && c.firstExit === undefined) noteGreen(ctx.run, tree, c.cmd);
  }
  const red = runs.flatMap((r, i) => {
    const item = items[i];
    if (item && r.timedOut) {
      return [`Check failed: \`${r.cmd}\` ${timeoutWhy(ctx, r).text}. Fix what makes it hang.\nLast lines of its output:\n${r.tail}`];
    }
    return item && !r.skipped && r.exit !== 0 ? [checkFeedback(ctx, item, r)] : [];
  });
  return { records, red };
}

/**
 * A red check after the human's hand fix (Q1: `v` at gate:limit) stops there again with its output and counts no
 * attempt; any other red check is a failed attempt (AC-33).
 */
export function failCheck(ctx: Ctx, task: CycleRecord, red: string[], handFix: LimitReason | undefined): StepEvent {
  if (handFix === undefined) return failAttempt(ctx, task, red.join("\n\n"));
  task.lastFeedback = red.join("\n\n");
  return toLimit(ctx.run, handFix, taskNext("implement", task.id));
}

/**
 * Runs the mode's commands, by exit code only (AC-19), up to the first red one; red is a failed attempt (AC-33).
 * Q1: commands.related is not one of them. It runs in its own step after the review (cycle/related.ts), so an attempt
 * the review rejects never pays for it. The quality floor: no change is committed without a green related check;
 * the only related runs dropped are those on attempts the review rejects anyway.
 */
export const checks: StepHandler = async (ctx, id) => {
  const task = taskOf(ctx, id);
  // AC-66: a weakened frozen test or a changed check config goes to the human before any check runs.
  // Q1: a change the implementer listed with its reason does not stop the driver; the review and gate:accept show it.
  const listed = lastCallOutput(ctx, "implement", parseImplement)?.testChanges ?? [];
  task.pendingChanges = splitListed(newChanges(ctx.projectDir, task, ctx.cfg.testGlobs), listed).rest;
  if (listed.length > 0) task.listedChanges = listed.map((l) => `${l.test} — ${l.reason}`);
  else delete task.listedChanges;
  // Q1: a listed test that names an AC id pins a spec decision: the human decides, like a test conflict.
  const pinned = pinnedTitles(ctx.projectDir, task, listed);
  if (pinned.length > 0) {
    // Q1: the titles on the card are what answer a allows; a title that appears later stops again.
    task.conflictChanges = pinned;
    task.pendingChanges = [];
    task.lastFeedback = `The implementer changed a test that names an acceptance criterion, so it pins a spec decision. The human decides:\n${pinned.map((p) => `- ${p}`).join("\n")}`;
    return toLimit(ctx.run, "test-conflict", taskNext("implement", task.id));
  }
  if (task.pendingChanges.length > 0) {
    task.lastFeedback = testChangesText(task.pendingChanges);
    return toLimit(ctx.run, "tests-changed", taskNext("checks", task.id));
  }
  // Defect 58: a test runner config that only lists new test files passes; the human sees it at gate:accept.
  const passed = newPassedChanges(ctx.projectDir, task, ctx.cfg.testGlobs);
  if (passed.length > 0) task.passedChanges = passed;
  else delete task.passedChanges;
  finishReplaceVerify(ctx, task);
  const info = ctx.mode.taskInfo(ctx, task.id);
  // cycle1 AC-1: the test files this task added or changed run first (Q1: a red new test shows at once), then the
  // task's checkCmd, then lint. Only the build of defect 122 comes before them.
  const items: CheckItem[] = buildItems(ctx);
  const fileCmds = testFileCommands(ctx.cfg.commands.testFile, testFileTargets(changedTestFiles(ctx.projectDir, baseOf(task), ctx.cfg.testGlobs), ctx.cfg.testGlobs));
  if (fileCmds.length > 0) items.push(partsItem("test-files", fileCmds));
  // The label tells whatOf and checkFeedback what the command is; an empty command is a verify in story mode.
  const isVerify = info.checkCmd.startsWith(".claude/bin/verify") || (info.checkCmd === "" && ctx.run.mode === "story");
  items.push({ label: isVerify ? "verify" : "test", cmd: info.checkCmd });
  items.push(...lintItems(ctx, task));
  const { records, red } = await runCheckItems(ctx, task, items);
  task.checks = records;
  // Q1: after `v` at gate:limit, a red check stops there again with its output; no attempt is counted.
  const handFix = ctx.run.handFix;
  // The human's own commit behind `v` or `e` is known to the run, so the next attempt does not stop on it.
  if (handFix !== undefined) {
    const head = headSha(ctx.projectDir);
    // A HEAD the run did not leave is the human's hand fix: the commit step may record it as the task's.
    if (head !== task.leftHead) task.handCommit = head;
    task.leftHead = head;
  }
  const related = taskRelatedSources(ctx, task).length > 0;
  // Q1: `v` covers the related check too, so the answer stays in the run until that step has run.
  if (red.length > 0 || !related) delete ctx.run.handFix;
  if (red.length > 0) return failCheck(ctx, task, red, handFix);
  // Q1: a listed change replaces the tests-changed stop, so the review always checks it, in every mode.
  if ((task.listedChanges ?? []).length > 0) return { type: "review" };
  // cycle1 AC-3: the review rule decides from the task diff, in every mode; an empty diff is reviewed too (AC-20, AC-46).
  const plan = reviewPlan(ctx.projectDir, baseOf(task), ctx.cfg, 0, stageSpec(ctx));
  if (plan.review) return { type: "review" };
  return { type: related ? "related" : "commit" };
};
