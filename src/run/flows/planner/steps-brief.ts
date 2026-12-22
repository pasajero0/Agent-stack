/**
 * Task mode: the plan step writes the task brief before implement (ADR 0018). The plan role returns the brief; the
 * driver checks it, writes the brief file and commits that path alone. Model: steps-plan.ts (story mode).
 * A refused brief commit keeps the file for the resume, which acts by what it finds (AC-8, AC-13).
 * committedBrief reads the committed brief for implement, review and fix tasks (AC-9, AC-14, AC-16).
 * Spec: docs/specs/taskplan1/SPEC.md, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-13, AC-15, AC-16.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../../utils/is-record.js";
import { git, headSha, restorePaths } from "../../../adapters/git/git.js";
import { codemapCard } from "../../../adapters/prompts/prompt-load.js";
import { briefPrompt } from "../../adapters/prompts/prompts-brief.js";
import { neverFails } from "../../adapters/run/plan-file.js";
import { cancelHint, resumeHint, type Ctx, type StepHandler } from "../../adapters/run/context.js";
import { checkAllowed } from "../../core/config/allow-list.js";
import { checkBrief, readBrief, renderBrief } from "../../core/rules/brief.js";
import { RunError } from "../../../shared/errors.js";
import { parsePlanOut } from "../../core/rules/schemas-parse.js";
import type { Brief, PlanOutput } from "../../core/rules/schemas.js";
import { humanFeedback } from "../../blocks/gate/common.js";
import { judgeCall } from "../../blocks/role/call.js";
import { boundedRole, requireBranch, requireClean, withFeedback, type RoleMark } from "../../blocks/role/role-bounds.js";
import { commitBrief } from "./plan-commit.js";
import { allowFailed, effectiveList } from "./plan-helpers.js";

/** The brief file of a run (taskplan1 Terms): the driver writes it, never the role. */
export const briefFile = (runId: string): string => `docs/tasks/${runId}.md`;

/** AC-6: the gate:accept card's line for the task brief. */
export function briefCardLine(runId: string, b: { goal: string; tier: string; complexity: string }): string {
  return `Brief: ${briefFile(runId)} — ${b.goal} (${b.tier} · ${b.complexity})`;
}

/** AC-4: the progress line of a plan step that has no architecture card for its prompt. */
const NO_CARD = "CODEMAP.md has no architecture card; the plan runs without it";

/**
 * The plan output of a task run. A role that asks for a human decision and gives no brief is not a schema miss:
 * the check sends it to gate:limit (AC-7).
 */
function parseBriefOut(v: unknown): PlanOutput | string {
  const out = parsePlanOut(v, "task");
  if (typeof out !== "string" || !isRecord(v) || v.brief !== undefined) return out;
  const asked = parsePlanOut(v, "story");
  return typeof asked !== "string" && asked.needsHumanDecision.length > 0 ? asked : out;
}

/** The verify checks of checkBrief: the allow list (a failed check stops the run, allow1 AC-5) and neverFails. */
function verifyChecks(ctx: Ctx): Parameters<typeof checkBrief>[1] {
  return {
    allowed: (cmd) => {
      const r = checkAllowed(ctx.projectDir, cmd);
      if (r.kind === "failed") throw allowFailed(ctx, r.why);
      return r.kind === "refused" ? r.why : null;
    },
    neverFails,
  };
}

/** One plan call for the brief, on opus: the prompt, then the human's feedback, the problems of the last try and the program's feedback. */
function callBrief(ctx: Ctx, base: string, problems: string | null): ReturnType<typeof judgeCall<PlanOutput>> {
  const human = humanFeedback(ctx.run);
  return judgeCall(ctx, "plan", (program) => withFeedback(base, [human, problems, program]), parseBriefOut);
}

/** The text of `path` at `ref`, exactly (`git` does not trim stdout); null when the blob is not there. */
function blobAt(dir: string, ref: string, path: string): string | null {
  const r = git(dir, ["show", `${ref}:${path}`]);
  return r.ok ? r.stdout : null;
}

/** AC-16: the stop of a run whose committed brief cannot be used; cancel is the only way out. */
function briefStop(ctx: Ctx, commit: string, path: string, problem: string): RunError {
  return new RunError(`Brief commit ${commit}, file ${path}: ${problem}; cancel this run and start a new one (${cancelHint(ctx.run.id)}).`, 1);
}

/**
 * AC-9: the task brief of a run with `briefCommit`, read from that commit (never the working tree) and checked as the
 * plan step checks it; null for a run without `briefCommit` (an old run keeps today's behaviour). A missing or invalid
 * blob stops the run (AC-16).
 */
export function committedBrief(ctx: Ctx): { text: string; value: Brief } | null {
  const commit = ctx.run.briefCommit;
  if (commit === undefined) return null;
  const path = briefFile(ctx.run.id);
  const text = blobAt(ctx.projectDir, commit, path);
  if (text === null) throw briefStop(ctx, commit, path, "the brief file is not found in this commit");
  const read = readBrief(text, ctx.run.id, verifyChecks(ctx));
  if (!read.ok) throw briefStop(ctx, commit, path, `the brief fails the checks (${read.problems.join("; ")})`);
  return { text, value: read.brief };
}

/** HEAD is the brief commit when it changes only the brief path and its blob equals the file on disk (AC-13). */
function headIsBrief(dir: string, path: string, onDisk: string): boolean {
  // diff-tree prints nothing for a root or a merge commit, so such a HEAD is never the brief commit.
  const changed = git(dir, ["diff-tree", "--no-commit-id", "--name-only", "--no-renames", "-r", "-z", "HEAD"]).stdout.split("\0").filter((p) => p !== "");
  return changed.length === 1 && changed[0] === path && blobAt(dir, "HEAD", path) === onDisk;
}

/**
 * The resume at plan (AC-13): acts by what it finds and never searches commit subjects. Returns true when the brief
 * is committed and the step moves on with no call; false when the role must run (an invalid file is deleted first).
 */
function resumeBrief(ctx: Ctx, path: string): boolean {
  const { run, projectDir: dir } = ctx;
  const abs = join(dir, path);
  const onDisk = existsSync(abs) ? readFileSync(abs, "utf8") : null;
  if (run.briefCommit !== undefined) {
    const blob = blobAt(dir, run.briefCommit, path);
    if (blob === null) throw briefStop(ctx, run.briefCommit, path, "the brief file is not found in this commit");
    if (onDisk !== blob) restorePaths(dir, run.briefCommit, [path]);
    return true;
  }
  if (onDisk === null) return false;
  if (headIsBrief(dir, path, onDisk)) {
    run.briefCommit = headSha(dir);
    return true;
  }
  const read = readBrief(onDisk, run.id, verifyChecks(ctx));
  if (read.ok) {
    run.briefCommit = commitBrief(ctx, path);
    return true;
  }
  rmSync(abs, { force: true });
  ctx.out(`plan: the brief file ${path} is invalid (${read.problems.join("; ")}); removed, running plan again.`);
  return false;
}

/**
 * Runs the plan role for the task brief (AC-5): one retry with the problems as feedback, then a stop at plan with the
 * resume hint (AC-7); a role that asks for a decision goes to gate:limit; the fuse as for any call step. A valid
 * brief is written to its file and committed alone on the run's branch, also in spec flow branch (AC-6, AC-15).
 */
const briefStep: StepHandler = async (ctx) => {
  const { run } = ctx;
  const dir = ctx.projectDir;
  const path = briefFile(run.id);
  requireBranch(ctx, run.branch);
  // AC-13: at plan the brief file is the one path that may be dirty (a refused commit keeps it, AC-8).
  requireClean(dir, "before the plan role", (p) => p === path);
  if (resumeBrief(ctx, path)) return { type: "briefed", task: ctx.mode.firstTask(ctx) };
  const card = codemapCard(dir);
  if (card.length === 0) {
    ctx.out(NO_CARD);
    ctx.progress.line(NO_CARD);
  }
  const mark: RoleMark = { head: headSha(dir), branch: run.branch };
  const base = briefPrompt(dir, { description: run.description, allowed: effectiveList(ctx) });
  let brief: Brief | null = null;
  return boundedRole<PlanOutput>(ctx, {
    role: "plan",
    mark,
    inBounds: () => false,
    call: (fb) => callBrief(ctx, base, fb),
    decisions: (v) => v.needsHumanDecision,
    check: async (value, found) => {
      if (value.brief === undefined) {
        found.problems.push("brief is required in a task run");
        return { asks: true };
      }
      const problems = checkBrief(value.brief, verifyChecks(ctx));
      if (problems.length > 0) {
        found.problems.push(...problems);
        return { asks: true };
      }
      brief = value.brief;
      return { asks: false };
    },
    accept: (value) => {
      if (brief === null) throw new Error("the plan step accepted no brief");
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), renderBrief(run.id, brief));
      run.briefCommit = commitBrief(ctx, path);
      run.humanDecisions.push(...value.needsHumanDecision);
      return { type: "briefed", task: ctx.mode.firstTask(ctx) };
    },
    finalText: (last) => `The plan role failed twice (${last.join("; ")}). The run stays at plan; ${resumeHint(run.id)} tries again.`,
  });
};

export const briefHandlers = { plan: briefStep };
