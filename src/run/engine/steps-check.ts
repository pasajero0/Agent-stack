/**
 * The checks, review and commit steps. Spec: docs/specs/v04/SPEC.md, AC-19, AC-20, AC-25, AC-33, AC-34, AC-39,
 * AC-42, AC-46, AC-55, AC-60, AC-66.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { verifyFailing, verifyTail, type CheckRun } from "../checks.js";
import { commitPaths, diffLines, dirtyPaths, git, headSha, normaliseHeader, taskDiffPaths } from "../git.js";
import { reviewPrompt } from "./prompts-task.js";
import { blockingCount, isBlocking, type ReviewOutput } from "../schemas.js";
import { parseImplement, parseReview } from "../schemas-parse.js";
import { namesAcId } from "../listed-changes.js";
import { judgeCall } from "./call.js";
import { Interrupted, type CheckItem, type Ctx, type StepHandler } from "./context.js";
import { driverCheck } from "./driver-check.js";
import { splitListed } from "./frozen.js";
import { specPath } from "./plan-file.js";
import { finishReplaceVerify } from "./replace-verify.js";
import { lastCallOutput, lastImplement, START_NOTE } from "./steps-implement.js";
import { changedTestFiles, noteGreen, testFileCommand, workTree } from "./test-files.js";
import { baseOf, failAttempt, taskOf, timedOutError, toLimit } from "./task-core.js";
import { newChanges, newPassedChanges, testChangesText } from "./task-changes.js";
import { taskNext, type StepEvent } from "./transitions.js";

/** Defect 60: the failing lines come from the whole output (the whole verify.log for a task's verify), the tail as before. */
function checkFeedback(ctx: Ctx, item: CheckItem, r: CheckRun): string {
  const stage = ctx.run.stage;
  const logTail = item.label === "verify" && stage ? verifyTail(ctx.projectDir, stage) : "";
  const tail = logTail || r.tail;
  const failing = logTail && stage ? verifyFailing(ctx.projectDir, stage) : (r.failing ?? "");
  const head = `Check failed: \`${r.cmd}\` exited ${r.exit}.`;
  if (failing === "") return `${head} Last lines of its output:\n${tail}`;
  return `${head}\nFailing tests (from the whole output):\n${failing}\nLast lines of its output:\n${tail}`;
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

/** What a refused check item is called on the gate:limit card (allow1). */
function whatOf(item: CheckItem, taskId: string): string {
  if (item.label === "verify") return `${taskId} verify`;
  if (item.label === "test-files") return "commands.testFile";
  return item.label === "test" ? "commands.test" : "commands.lint";
}

/**
 * Runs one check; a red run is run again up to CHECK_RERUNS times, and the last run decides. A refused command
 * throws before it runs, so it is never rerun (allow1 AC-10).
 */
async function runItem(ctx: Ctx, cmd: string, what: string, number: number, count: number): Promise<CheckRun> {
  let r = await driverCheck(ctx, cmd, what, { number, count });
  const firstExit = r.exit;
  for (let n = 0; n < CHECK_RERUNS && needsRerun(r); n++) r = await driverCheck(ctx, cmd, what, { number, count, rerun: true });
  // Exit 0 after a non-zero first exit: only a rerun turned it green.
  return firstExit !== 0 && r.exit === 0 ? { ...r, firstExit } : r;
}

/** Runs the mode's commands, by exit code only (AC-19); red is a failed attempt (AC-33), a timeout exits 1 (AC-60). */
export const checks: StepHandler = async (ctx, id) => {
  const task = taskOf(ctx, id);
  // AC-66: a weakened frozen test or a changed check config goes to the human before any check runs.
  // Q1: a change the implementer listed with its reason does not stop the driver; the review and gate:accept show it.
  const listed = lastCallOutput(ctx, "implement", parseImplement)?.testChanges ?? [];
  task.pendingChanges = splitListed(newChanges(ctx.projectDir, task, ctx.cfg.testGlobs), listed).rest;
  if (listed.length > 0) task.listedChanges = listed.map((l) => `${l.test} — ${l.reason}`);
  else delete task.listedChanges;
  // Q1: a listed test that names an AC id pins a spec decision: the human decides, like a test conflict.
  const pinned = listed.filter((l) => namesAcId(l.test));
  if (pinned.length > 0) {
    task.lastFeedback = `The implementer changed a test that names an acceptance criterion, so it pins a spec decision. The human decides:\n${pinned.map((l) => `- ${l.test} — ${l.reason}`).join("\n")}`;
    return toLimit(ctx, "test-conflict", taskNext("implement", task.id));
  }
  if (task.pendingChanges.length > 0) {
    task.lastFeedback = testChangesText(task.pendingChanges);
    return toLimit(ctx, "tests-changed", taskNext("checks", task.id));
  }
  // Defect 58: a test runner config that only lists new test files passes; the human sees it at gate:accept.
  const passed = newPassedChanges(ctx.projectDir, task, ctx.cfg.testGlobs);
  if (passed.length > 0) task.passedChanges = passed;
  else delete task.passedChanges;
  finishReplaceVerify(ctx, task);
  const info = ctx.mode.taskInfo(ctx, task.id);
  const items = ctx.mode.checkItems(ctx, task, info);
  // Q1: the test files this task added or changed run first, so a red new test shows at once.
  const fileCmd = testFileCommand(ctx.cfg.commands.testFile, changedTestFiles(ctx.projectDir, baseOf(task), ctx.cfg.testGlobs));
  if (fileCmd !== "") items.unshift({ label: "test-files", cmd: fileCmd });
  const runs: CheckRun[] = [];
  // Q1: the tree the checks run on; a check that changes a file leaves no tree to mark green.
  const tree = workTree(ctx.projectDir);
  // Q1 AC-78: the number and the count of the lines are of the commands that run; an empty one is skipped.
  const count = items.filter((it) => it.cmd.trim() !== "").length;
  let number = 0;
  for (const item of items) {
    if (item.cmd.trim() !== "") number += 1;
    const r = await runItem(ctx, item.cmd, whatOf(item, task.id), number, count);
    if (r.aborted) throw new Interrupted();
    if (r.timedOut) throw timedOutError(ctx, "checks", r);
    runs.push(r);
    // Q1: a red new test ends the checks here; the rest would only run on a tree that is already red.
    if (item.label === "test-files" && !r.skipped && r.exit !== 0) break;
  }
  task.checks = runs.map((r, i) => ({
    cmd: r.cmd.trim() === "" ? `(empty ${items[i]?.label ?? "check"} command)` : r.cmd,
    exit: r.exit,
    skipped: r.skipped,
    ...(r.firstExit === undefined ? {} : { firstExit: r.firstExit }),
  }));
  // Q1: a command green on its first run is marked green on the tree the checks ran on. gate:measure skips it only
  // when the commit tree is that same tree.
  if (tree !== null && workTree(ctx.projectDir) === tree) {
    for (const c of task.checks) if (!c.skipped && c.exit === 0 && c.firstExit === undefined) noteGreen(ctx.run, tree, c.cmd);
  }
  const red = runs.flatMap((r, i) => {
    const item = items[i];
    return item && !r.skipped && r.exit !== 0 ? [checkFeedback(ctx, item, r)] : [];
  });
  // Q1: after `v` at gate:limit, a red check stops there again with its output; no attempt is counted.
  const handFix = ctx.run.handFix;
  delete ctx.run.handFix;
  if (red.length > 0 && handFix !== undefined) {
    task.lastFeedback = red.join("\n\n");
    return toLimit(ctx, handFix, taskNext("implement", task.id));
  }
  if (red.length > 0) return failAttempt(ctx, task, red.join("\n\n"));
  // Q1: a listed change replaces the tests-changed stop, so the review always checks it, in every mode.
  if ((task.listedChanges ?? []).length > 0) return { type: "review" };
  // The mode decides, an empty diff included: task mode reviews it before commit "empty" (AC-20, AC-46).
  return ctx.mode.needsReview(ctx, task, diffLines(ctx.projectDir, baseOf(task))) ? { type: "review" } : { type: "commit" };
};

// ---- review ----

const MAX_FILE_CHARS = 20_000;

/**
 * The stage's spec file in task mode, or null. It is never task work (defer1 Contract): a spec edit made while
 * gate:limit waits stays out of the review diff and the task commit; the next implement or gate:accept shows it.
 */
function stageSpec(ctx: Ctx): string | null {
  return ctx.run.mode === "task" && ctx.run.stage !== null ? specPath(ctx.cfg, ctx.run.stage) : null;
}

/** The task diff as text: tracked changes against the base, then each untracked file in full; `spec` is left out. */
export function taskDiffText(dir: string, base: string, spec: string | null = null): string {
  const tracked = git(dir, ["diff", "--no-renames", base, "--", ".", ":(exclude).claude/tmp", ...(spec === null ? [] : [`:(exclude)${spec}`])]).stdout;
  const untracked = git(dir, ["ls-files", "--others", "--exclude-standard", "-z"])
    .stdout.split("\0")
    .filter((p) => p !== "" && !p.startsWith(".claude/tmp/"));
  const fresh = untracked.map((p) => {
    let body: string;
    try {
      body = readFileSync(join(dir, p), "utf8").slice(0, MAX_FILE_CHARS);
    } catch {
      body = "(unreadable)";
    }
    return `--- new file ${p}\n${body}`;
  });
  return [tracked.trimEnd(), ...fresh].filter((s) => s !== "").join("\n\n") || "(empty diff)";
}

function where(f: { file?: string; line?: number }): string {
  if (!f.file) return "";
  return f.line === undefined ? ` (${f.file})` : ` (${f.file}:${f.line})`;
}

/** `unclear`, warnings and suggestions: they go to the gate as notes. */
function reviewNotes(r: ReviewOutput): string[] {
  const notes = r.spec === "unclear" ? ["review: spec verdict unclear"] : [];
  for (const f of r.findings) if (f.severity !== "critical") notes.push(`review ${f.severity}: ${f.text}${where(f)}`);
  return notes;
}

function blockingItems(r: ReviewOutput): string {
  const items: string[] = [];
  if (r.spec === "fail") items.push("spec: fail");
  if (r.quality === "fail") items.push("quality: fail");
  if (!r.verifyProves) items.push("verify does not prove the task's criteria");
  for (const f of r.findings) if (f.severity === "critical") items.push(`critical: ${f.text}${where(f)}`);
  return `The review blocks (count ${blockingCount(r)}):\n${items.map((i) => `- ${i}`).join("\n")}`;
}

/** Reviews the task diff (AC-20); blocking is a new attempt (AC-34) or the review loop (AC-39). */
export const review: StepHandler = async (ctx, id) => {
  const task = taskOf(ctx, id);
  const info = ctx.mode.taskInfo(ctx, task.id);
  const diff = taskDiffText(ctx.projectDir, baseOf(task), stageSpec(ctx));
  const report = lastImplement(ctx).report;
  const prompt = (feedback: string | null): string => {
    const p = reviewPrompt(ctx.projectDir, { taskId: task.id, taskDesc: info.desc, criteria: info.criteria, diff, report, verify: info.verify, verifyChanges: task.verifyChanges ?? [], listedChanges: task.listedChanges ?? [] });
    return feedback ? `${p}\n\n${feedback}` : p;
  };
  const r = await judgeCall(ctx, "review", prompt, parseReview);
  if (r.kind === "fuse") return toLimit(ctx, "fuse", ctx.run.next);
  // The start check's note (AC-63) outlives the review's own notes, which replace each other.
  task.notes = [...task.notes.filter((n) => n.startsWith(START_NOTE)), ...reviewNotes(r.value)];
  if (!isBlocking(r.value)) return { type: "pass" };
  const count = blockingCount(r.value);
  const previous = task.blockingCount;
  task.blockingCount = count;
  const feedback = blockingItems(r.value);
  if (previous !== null && count >= previous) {
    task.lastFeedback = feedback;
    return toLimit(ctx, "review-loop", taskNext("implement", task.id));
  }
  return failAttempt(ctx, task, feedback);
};

// ---- commit ----

/**
 * Commits exactly the task diff with the normalised header (AC-20, AC-25). A HEAD that already carries the
 * header is recorded (AC-55); an empty diff is `"empty"` (AC-46); a refusal is a new attempt (AC-42).
 */
export const commit: StepHandler = async (ctx, id) => {
  const task = taskOf(ctx, id);
  const dir = ctx.projectDir;
  const base = baseOf(task);
  const after = (): StepEvent => {
    const next = ctx.mode.nextTaskAfter(ctx, task.id);
    return next === null ? { type: "committed-last" } : { type: "committed", task: next };
  };
  const out = lastImplement(ctx);
  const header = normaliseHeader(out.commit.type, ctx.run.mode === "task" ? ctx.run.stage : "quick", out.commit.subject);
  const head = headSha(dir);
  if (head !== base && git(dir, ["log", "-1", "--format=%s"]).stdout.trim() === header) {
    task.commit = head;
    return after();
  }
  // defer1: the spec file is never in a task commit, also after `v` or `e` with a spec edit in the tree.
  const spec = stageSpec(ctx);
  const work = (paths: string[]): string[] => paths.filter((p) => p !== spec);
  // Q1: a commit the human made by hand (gate:limit `v`) carries the task: nothing is left to commit, so HEAD is the commit.
  if (head !== base && work(dirtyPaths(dir)).length === 0 && git(dir, ["merge-base", "--is-ancestor", base, "HEAD"]).ok) {
    task.commit = head;
    return after();
  }
  const paths = work(taskDiffPaths(dir, base));
  if (paths.length === 0) {
    task.commit = "empty";
    return after();
  }
  const c = commitPaths(dir, paths, header);
  if (!c.ok || c.sha === null) return failAttempt(ctx, task, `The commit was refused by git:\n${c.output.trim()}`);
  task.commit = c.sha;
  return after();
};
