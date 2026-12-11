/**
 * The implement step and the outputs of earlier calls. Spec: docs/specs/v04/SPEC.md, AC-16, AC-30, AC-35, AC-38,
 * AC-43, AC-63, AC-64; docs/specs/cycle1/SPEC.md (cycle1).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../../utils/is-record.js";
import { RunError } from "../../core/rules/errors.js";
import { toLimit } from "../../core/rules/to-limit.js";
import { currentBranch, git, headSha, softReset } from "../../adapters/git/git.js";
import { conflictText, implementPrompt } from "../../adapters/prompts/prompts-task.js";
import type { ImplementOutput } from "../../core/rules/schemas.js";
import { parseImplement } from "../../core/rules/schemas-parse.js";
import { runDir } from "../../core/run-file/store.js";
import type { Role, CycleRecord } from "../../core/types/types.js";
import { NetworkStop, roleCall } from "../../blocks/role/call.js";
import { resumeHint, type Ctx, type StepHandler, type TaskInfo } from "../../adapters/run/context.js";
import { requireAllowed, runCheckStep } from "../../blocks/check/driver-check.js";
import { planName } from "../../adapters/run/plan-file.js";
import { implementRoute } from "../planner/plan-helpers.js";
import { requireBranch } from "../../blocks/role/role-bounds.js";
import { taskOf } from "../../blocks/check/task-core.js";
import { failAttempt } from "./retry.js";
import { runGenerators } from "./generate.js";
import { taskNext } from "../../core/rules/transitions.js";
import { specChanged, toSpecApprove } from "../planner/spec-change.js";
import { commandName } from "../../core/config/command.js";

const short = (sha: string): string => sha.slice(0, 7);
const CONTINUE = "continue from `git status`.";
/** Q1: the line a network stop adds in front of the feedback; added once, however many network stops follow. */
export const NETWORK_FEEDBACK = "The previous call failed on the network or proxy; no attempt was counted; " + CONTINUE;

/**
 * A HEAD that is not the one the driver left after the last implement call means the branch moved outside the
 * run: nothing in the repo is changed and the run stops. The HEAD it named is accepted on the next resume, so the
 * human may keep the commits; a branch put back at the left HEAD passes too. An accepted HEAD that no longer
 * contains the task base becomes the base, so the task diff holds no change of the removed commits.
 */
function requireUnmoved(ctx: Ctx, task: CycleRecord): void {
  const left = task.leftHead;
  const base = task.taskBase;
  if (base === null || left === undefined) return;
  const dir = ctx.projectDir;
  const head = headSha(dir);
  if (head === left) return;
  const contains = (sha: string): boolean => git(dir, ["merge-base", "--is-ancestor", sha, head]).ok;
  if (head === task.movedHead) {
    if (!contains(base)) task.taskBase = head;
    return;
  }
  task.movedHead = head;
  if (!contains(left)) {
    throw new RunError(
      `Branch ${ctx.run.branch} was reset or rewritten below ${short(left)}: HEAD is now ${short(head)}. The program changed nothing. Restore it, or ${resumeHint(ctx.run.id)} to start the attempt from the new HEAD.`,
      1
    );
  }
  const log = git(dir, ["log", "--reverse", "--format=%h %s", `${left}..${head}`]).stdout.trim();
  const found = `New commits:\n${log.split("\n").map((l) => `  ${l}`).join("\n")}`;
  throw new RunError(
    `Branch ${ctx.run.branch} moved outside the run: the program left HEAD at ${short(left)}, and it is now ${short(head)}. ${found}\nThe program changed nothing. Move them off the branch, or keep them (they become part of ${task.id}'s diff), then ${resumeHint(ctx.run.id)}.`,
    1
  );
}

/**
 * Undoes a commit or a branch switch the role made in this call (AC-43): soft-reset to `mark`, the HEAD right
 * before the call, keeping the edits, and return to the run's branch. The feedback for the failed attempt, or
 * null when nothing was undone.
 */
function undoGitSideEffects(ctx: Ctx, mark: string): string | null {
  const dir = ctx.projectDir;
  const want = ctx.run.branch;
  const notes: string[] = [];
  const branch = currentBranch(dir);
  /**
   * Soft-resets the checked-out branch to the mark when the role committed on top of it. Off the run's branch
   * a HEAD that does not descend from the mark (main in story mode) is left alone: only the switch is undone.
   */
  const resetCommits = (onRunBranch: boolean): void => {
    if (headSha(dir) === mark) return;
    if (!git(dir, ["merge-base", "--is-ancestor", mark, "HEAD"]).ok) {
      if (!onRunBranch) return;
      throw new RunError(
        `implement moved HEAD off ${short(mark)}; it cannot be reset without losing work. Restore ${want} at ${short(mark)} by hand, then ${resumeHint(ctx.run.id)}.`,
        1
      );
    }
    softReset(dir, mark);
    const note = `You made a commit; the program soft-reset it to ${short(mark)} and kept your edits. Do not commit: the program commits.`;
    if (!notes.includes(note)) notes.push(note);
  };
  resetCommits(branch === want);
  if (branch !== want) {
    const r = git(dir, ["checkout", "-q", want]);
    if (!r.ok) {
      throw new RunError(
        `implement left the run's branch ${want} for ${branch ?? "a detached HEAD"}, and the program cannot return without losing edits: ${(r.stderr || r.stdout).trim()}. Move the edits to ${want} by hand, then ${resumeHint(ctx.run.id)}.`,
        1
      );
    }
    notes.push(`You switched to ${branch ?? "a detached HEAD"}; the program returned to ${want} with your edits. Do not branch.`);
    // A commit made on the run's branch before the switch (AC-43).
    resetCommits(true);
  }
  return notes.length > 0 ? notes.join("\n") : null;
}

/** The start of the note the start check leaves (AC-63); a review keeps it when it replaces the notes. */
export const START_NOTE = "its verify passed before the task started";

/**
 * AC-63: before a task's first attempt, its verify through `.claude/bin/verify --dry`: guarded like any verify
 * (the plan file is re-read, so a rewritten command is not run raw), and nothing is recorded. Green there means
 * the verify cannot show the task's work, e.g. a test file that is missing and skipped. It is a note, not a
 * stop: a docs-only task may well have `true`.
 */
async function startCheck(ctx: Ctx, task: CycleRecord, info: TaskInfo): Promise<void> {
  // taskplan1 AC-9: a task run's verify comes from its brief; it has no plan file for .claude/bin/verify to read.
  if (info.verify.trim() === "" || ctx.run.mode === "task") return;
  const cmd = `.claude/bin/verify --dry ${task.id}`;
  const r = await runCheckStep(ctx, cmd, `${task.id} verify`, { onTimeout: { throw: "start check" } });
  if (!r.skipped && r.exit === 0) task.notes.push(`${START_NOTE}, so it may not test the task: check the plan's verify.`);
}

export const implement: StepHandler = async (ctx, id) => {
  // AC-88: every attempt, T and F, starts from the approved spec.
  if (specChanged(ctx)) return toSpecApprove(ctx);
  const task = taskOf(ctx, id);
  // Q1: `v` covers the hand fix only. It waits for the related step; a review that rejected the fix ends it here.
  delete ctx.run.handFix;
  // The undo after the call moves the run's branch, so the call starts only there.
  requireBranch(ctx, ctx.run.branch);
  const info = ctx.mode.taskInfo(ctx, task.id);
  // allow1 AC-10: before every implement call, so a refused verify never reaches implement's --allowedTools.
  if (info.verify.trim() !== "") requireAllowed(ctx, info.verify, `${task.id} verify`);
  if (task.taskBase === null) {
    // The base is read first: a failure after the note would leave taskBase null and add the note twice.
    const base = headSha(ctx.projectDir);
    await startCheck(ctx, task, info);
    task.taskBase = base;
  }
  if (task.attempts === 0) task.attempts = 1;
  const commands = { test: ctx.cfg.commands.test, lint: ctx.cfg.commands.lint, verify: info.verify, testFile: ctx.cfg.commands.testFile, testGlobs: ctx.cfg.testGlobs };
  const prompt = implementPrompt(ctx.projectDir, { taskId: task.id, taskDesc: info.desc, criteria: info.criteria, feedback: task.lastFeedback, humanAnswers: task.humanAnswers ?? [], commands, generate: ctx.cfg.commands.generate, planName: planName(ctx.projectDir, ctx.run.stage), ...(info.brief ? { brief: info.brief.text } : {}) });
  // After the prompt: a missing skill (checks1 AC-7) names its own fix first. Before the mark, which accepts HEAD.
  requireUnmoved(ctx, task);
  const route = implementRoute(ctx.cfg.routing, info, task);
  let r: Awaited<ReturnType<typeof roleCall<ImplementOutput>>>;
  // Only the commits made during this call are the role's.
  const mark = headSha(ctx.projectDir);
  task.leftHead = mark;
  delete task.movedHead;
  const undo = (): string | null => {
    const notes = undoGitSideEffects(ctx, mark);
    task.leftHead = headSha(ctx.projectDir);
    return notes;
  };
  try {
    r = await roleCall(ctx, { role: "implement", commands }, route.model, prompt, parseImplement, route.effort);
  } catch (e) {
    // A call that threw (network, infra, schema, SIGINT) has its commit undone now: the next attempt cannot tell
    // it from a commit made outside the run. A failed undo is printed and the call's own error is kept.
    let undone: string | null = null;
    try {
      undone = undo();
    } catch (u) {
      ctx.out(u instanceof Error ? u.message : String(u));
    }
    // The role hears on the next attempt that it committed, whatever the call threw.
    if (undone !== null) task.lastFeedback = task.lastFeedback ? `${task.lastFeedback}\n${undone}` : undone;
    // Q1 (defect 80): the network failed on every call; no attempt is counted, and the human retries at gate:limit.
    if (e instanceof NetworkStop) {
      // The network line goes in front: the review findings and red checks of this attempt stay in the feedback.
      const fb = task.lastFeedback;
      if (!fb?.startsWith(NETWORK_FEEDBACK)) task.lastFeedback = fb ? `${NETWORK_FEEDBACK}\n\n${fb}` : NETWORK_FEEDBACK;
      return toLimit(ctx.run, "network", ctx.run.next);
    }
    throw e;
  }
  const stray = undo();
  if (r.kind === "fuse") {
    // A call stopped by error_max_budget_usd left edits, like an interrupted implement (AC-30, AC-35).
    const why = r.midCall ? `The previous session hit the budget limit. Its edits are kept; ${CONTINUE}` : null;
    const feedback = [why, stray].filter((s) => s !== null).join("\n");
    if (feedback !== "") task.lastFeedback = feedback;
    return toLimit(ctx.run, "fuse", ctx.run.next);
  }
  if (r.kind === "failed") {
    const why = `The previous attempt ended early: ${r.message}. Its edits are kept; ${CONTINUE}`;
    // Q1: an error during execution (an API or environment error) is not the model's weakness, so the retry keeps
    // the route. Max turns and the step timeout are the model's own ending: the retry route. A network failure
    // never gets here: it is infra, roleCall throws, and no attempt is counted. A commit or a branch switch by the
    // role (stray) is the model's own: the retry route.
    return failAttempt(ctx, task, stray ? `${why}\n${stray}` : why, r.ending === "exec-error" && stray === null);
  }
  ctx.run.humanDecisions.push(...r.value.needsHumanDecision);
  if (stray) return failAttempt(ctx, task, stray);
  if (r.value.status === "BLOCKED") {
    task.lastFeedback = `The implementer reported BLOCKED: ${r.value.report}`;
    return toLimit(ctx.run, "blocked", taskNext("implement", task.id));
  }
  if (r.value.status === "TEST_CONFLICT") {
    // AC-64: the human decides; the attempt is not counted and its edits stay.
    delete task.conflictChanges; // Q1: this card shows no titles, so it offers no a
    task.lastFeedback = conflictText(r.value.conflict, info.criteria);
    return toLimit(ctx.run, "test-conflict", taskNext("implement", task.id));
  }
  // Files a script writes from the code: the driver runs the script after implement, before the checks.
  return (await runGenerators(ctx, task)) ?? { type: "done" };
};

/**
 * The output of the newest `calls/<n>-<role>.json`, or null when there is none, it is not valid, or (with
 * `newerThan`, epoch ms) it was written at or before that time.
 */
export function lastCallOutput<T>(ctx: Ctx, role: Role, parse: (v: unknown) => T | string, newerThan: number | null = null): T | null {
  const dir = join(runDir(ctx.projectDir, ctx.run.id), "calls");
  const pattern = new RegExp(`^(\\d+)-${role}\\.json$`);
  let best = -1;
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    const m = pattern.exec(name);
    if (m) best = Math.max(best, Number(m[1]));
  }
  if (best < 0) return null;
  const file = join(dir, `${best}-${role}.json`);
  if (newerThan !== null && statSync(file).mtimeMs <= newerThan) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  const out = parse(isRecord(raw) && isRecord(raw.result) ? raw.result.structured_output : undefined);
  return typeof out === "string" ? null : out;
}

/** The newest implement call's output: the DONE that checks, review and commit act on. */
export function lastImplement(ctx: Ctx): ImplementOutput {
  const out = lastCallOutput(ctx, "implement", parseImplement);
  if (out === null) {
    const dir = join(runDir(ctx.projectDir, ctx.run.id), "calls");
    throw new RunError(`No valid implement output in ${dir}; the run cannot go on. Cancel it: ${commandName()} run --cancel ${ctx.run.id}.`, 1);
  }
  return out;
}
