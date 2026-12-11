/**
 * Task mode: the plan step writes the task brief before implement (ADR 0018). The plan role returns the brief; the
 * driver checks it, writes the brief file and commits that path alone. Model: steps-plan.ts (story mode).
 * Spec: docs/specs/taskplan1/SPEC.md, AC-4, AC-5, AC-6, AC-7, AC-15.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../../utils/is-record.js";
import { headSha } from "../../adapters/git/git.js";
import { codemapCard } from "../../adapters/prompts/prompt-load.js";
import { briefPrompt } from "../../adapters/prompts/prompts-brief.js";
import { neverFails } from "../../adapters/run/plan-file.js";
import { resumeHint, type Ctx, type StepHandler } from "../../adapters/run/context.js";
import { checkAllowed } from "../../core/config/allow-list.js";
import { checkBrief, renderBrief } from "../../core/rules/brief.js";
import { parsePlanOut } from "../../core/rules/schemas-parse.js";
import type { Brief, PlanOutput } from "../../core/rules/schemas.js";
import { humanFeedback } from "../../blocks/gate/common.js";
import { judgeCall } from "../../blocks/role/call.js";
import { boundedRole, requireBranch, requireClean, withFeedback, type RoleMark } from "../../blocks/role/role-bounds.js";
import { commitBrief } from "./plan-commit.js";
import { allowFailed, effectiveList } from "./plan-helpers.js";

/** The brief file of a run (taskplan1 Terms): the driver writes it, never the role. */
const briefFile =(runId: string): string => `docs/tasks/${runId}.md`;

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

/**
 * Runs the plan role for the task brief (AC-5): one retry with the problems as feedback, then a stop at plan with the
 * resume hint (AC-7); a role that asks for a decision goes to gate:limit; the fuse as for any call step. A valid
 * brief is written to its file and committed alone on the run's branch, also in spec flow branch (AC-6, AC-15).
 */
const briefStep: StepHandler = async (ctx) => {
  const { run } = ctx;
  const dir = ctx.projectDir;
  requireBranch(ctx, run.branch);
  requireClean(dir, "before the plan role");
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
      const path = briefFile(run.id);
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
