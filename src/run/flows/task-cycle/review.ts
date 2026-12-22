/**
 * The review step. Spec: docs/specs/v04/SPEC.md, AC-20, AC-34, AC-39, AC-63; docs/specs/cycle1/SPEC.md (cycle1).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { git, mustGit, untrackedPaths } from "../../../adapters/git/git.js";
import { unplannedFiles } from "../../core/rules/unplanned.js";
import { briefFile } from "../planner/steps-brief.js";
import { isFixId } from "../../core/rules/task-ids.js";
import { reviewPrompt } from "../../adapters/prompts/prompts-task.js";
import { blockingCount, isBlocking, type ReviewOutput } from "../../core/rules/schemas.js";
import { parseReview } from "../../core/rules/schemas-parse.js";
import { judgeCall } from "../../blocks/role/call.js";
import type { Ctx, StepHandler } from "../../adapters/run/context.js";
import { specPath } from "../../adapters/run/plan-file.js";
import { baseOf, taskOf, taskRelatedSources } from "../../blocks/check/task-core.js";
import { toLimit } from "../../core/rules/to-limit.js";
import { taskNext } from "../../core/rules/transitions.js";
import { lastImplement, START_NOTE } from "./implement.js";
import { failAttempt } from "./retry.js";
import { reviewPlan } from "./review-rule.js";

const MAX_FILE_CHARS = 20_000;

/**
 * The stage's spec file in story mode, or null. It is never task work (defer1 Contract): a spec edit made while
 * gate:limit waits stays out of the review diff and the task commit; the next implement or gate:accept shows it.
 */
export function stageSpec(ctx: Ctx): string | null {
  return ctx.run.mode === "story" && ctx.run.stage !== null ? specPath(ctx.cfg, ctx.run.stage) : null;
}

/** The task diff as text: tracked changes against the base, then each untracked file in full; `spec` is left out. */
function taskDiffText(dir: string, base: string, spec: string | null = null): string {
  const tracked = git(dir, ["diff", "--no-renames", base, "--", ".", ":(exclude).claude/tmp", ...(spec === null ? [] : [`:(exclude)${spec}`])]).stdout;
  const untracked = untrackedPaths(dir);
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

/**
 * AC-11, AC-12, AC-16: the unplanned files of a task-1 diff; [] for a fix task or a run without a brief.
 * Added tracked paths (a rename at its new path) and untracked paths not ignored by git; the brief file when changed.
 */
function unplannedOf(ctx: Ctx, dir: string, base: string, taskId: string, brief: { files: string[] } | undefined): string[] {
  if (brief === undefined || isFixId(taskId)) return [];
  const names = (args: string[]): string[] => mustGit(dir, ["diff", "--name-only", "--no-renames", "-z", ...args, base, "--", ".", ":(exclude).claude/tmp"]).split("\0").filter((p) => p !== "");
  const added = [...names(["--diff-filter=A"]), ...untrackedPaths(dir)];
  const file = briefFile(ctx.run.id);
  return unplannedFiles(added, brief, names([]).includes(file) ? file : null);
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

function blockingItems(r: ReviewOutput, hasCriteria: boolean): string {
  const items: string[] = [];
  if (r.spec === "fail") items.push("spec: fail");
  if (r.quality === "fail") items.push("quality: fail");
  if (!r.verifyProves && hasCriteria) items.push("verify does not prove the task's criteria");
  for (const f of r.findings) if (f.severity === "critical") items.push(`critical: ${f.text}${where(f)}`);
  return `The review blocks (count ${blockingCount(r, hasCriteria)}):\n${items.map((i) => `- ${i}`).join("\n")}`;
}

/**
 * Reviews the task diff (AC-20); blocking is a new attempt (AC-34) or the review loop (AC-39). A small and a full
 * review both run on opus, with the same prompt and output: the review is judgment (glossary: Cheapen mechanics,
 * never judgment; the Owner decided so on 04/12). The depth is still decided and recorded on the task (cycle1 AC-5, A2).
 */
export const review: StepHandler = async (ctx, id) => {
  const task = taskOf(ctx, id);
  const info = ctx.mode.taskInfo(ctx, task.id);
  const diff = taskDiffText(ctx.projectDir, baseOf(task), stageSpec(ctx));
  const report = lastImplement(ctx).report;
  const unplanned = unplannedOf(ctx, ctx.projectDir, baseOf(task), task.id, info.brief?.value);
  const prompt = (feedback: string | null): string => {
    const p = reviewPrompt(ctx.projectDir, { taskId: task.id, taskDesc: info.desc, criteria: info.criteria, diff, report, verify: info.verify, verifyChanges: task.verifyChanges ?? [], listedChanges: task.listedChanges ?? [], humanAnswers: task.humanAnswers ?? [], ...(info.brief ? { brief: info.brief.text, unplanned } : {}) });
    return feedback ? `${p}\n\n${feedback}` : p;
  };
  // cycle1 AC-5, A3: the depth comes from the diff now, so a resume or a retry decides it again.
  task.reviewDepth = reviewPlan(ctx.projectDir, baseOf(task), ctx.cfg, (task.listedChanges ?? []).length, stageSpec(ctx)).depth;
  const r = await judgeCall(ctx, "review", prompt, parseReview, "opus");
  if (r.kind === "fuse") return toLimit(ctx.run, "fuse", ctx.run.next);
  // The start check's note (AC-63) outlives the review's own notes, which replace each other.
  task.notes = [...task.notes.filter((n) => n.startsWith(START_NOTE)), ...reviewNotes(r.value)];
  // Only a plan task of a story (story mode with a stage) can list no criteria; a task-mode task keeps verifyProves.
  const hasCriteria = info.criteria.length > 0 || stageSpec(ctx) === null;
  // Q1: a passed review is followed by the related check when there is one to run, else by the commit.
  if (!isBlocking(r.value, hasCriteria)) return { type: taskRelatedSources(ctx, task).length === 0 ? "pass" : "related" };
  const count = blockingCount(r.value, hasCriteria);
  const previous = task.blockingCount;
  task.blockingCount = count;
  const feedback = blockingItems(r.value, hasCriteria);
  if (previous !== null && count >= previous) {
    task.lastFeedback = feedback;
    return toLimit(ctx.run, "review-loop", taskNext("implement", task.id));
  }
  return failAttempt(ctx, task, feedback);
};
