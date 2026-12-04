/**
 * Task mode: the plan step and gate:plan-approve. Spec: docs/specs/v04/SPEC.md, "Task mode" table, "Valid
 * plan", AC-12, AC-13, AC-14, AC-40, AC-45.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import { allowedList, checkAllowed, checkFailed } from "../allow-list.js";
import { RunError } from "../errors.js";
import { headSha } from "../git.js";
import { isRisky, planPrompt } from "../prompts.js";
import { parsePlanOut } from "../schemas.js";
import { writeRun } from "../store.js";
import type { GateRecord, RunFile } from "../types.js";
import { judgeCall } from "./call.js";
import { newTask, resumeHint, type Ctx, type StepHandler, type TaskInfo } from "./context.js";
import { estimate, estimateText } from "./timing.js";
import { A, decisionFacts, Facts, GateChanged, invalid, sha256, showCard, type CardInput } from "./card.js";
import { ask, comment, humanFeedback, NO_INPUT, recordGate } from "./gate-common.js";
import { specChanged, toSpecApprove } from "./spec-change.js";
import { criteriaOf, deletePlan, parsePlan, planSha256, readPlan, readSpec, tasksPath, type PlanTask } from "./plan-file.js";
import { boundsFeedback, checkRole, guardRole, requireBranch, requireClean, undoGit, undoOutside, withFeedback, type RoleMark } from "./role-bounds.js";
import { implementRoute, lastCallOutput } from "./steps-implement.js";
import { toLimit } from "./task-core.js";
import { readMapLines, scoutMapPath } from "./steps-scout.js";
import { proposalOf, stageOf } from "./steps-spec.js";
import { transition, type StepEvent } from "./transitions.js";

/** A plan task as implement, checks and review see it; risky for every tier (effort1 AC-4). */
export function planTaskInfo(t: PlanTask, specMd: string): TaskInfo {
  const criteria = criteriaOf(specMd, t.ac);
  const risky = [t.desc, ...criteria].some(isRisky);
  return { id: t.id, desc: t.desc, criteria, tier: t.tier, complexity: t.complexity, risky, fix: false, verify: t.verify };
}

const lastPlanGate = (run: RunFile): GateRecord | undefined => [...run.gates].reverse().find((g) => g.gate === "gate:plan-approve");

/** The last plan-approve decision, if it was a reject: the plan run answers its comment. */
function lastReject(run: RunFile): GateRecord | null {
  const last = lastPlanGate(run);
  return last?.decision === "reject" ? last : null;
}

/**
 * A tasks.json left by an interrupted plan call, kept for the gate when valid (with the needsHumanDecision of
 * a plan call newer than the last plan-approve decision, if any). The rejected plan itself (a kill between the
 * reject and its deletion: its sha256, or for a record without one an mtime not newer than the reject) and an
 * invalid one are deleted; guard-file blocks the role from rewriting an existing file.
 */
function keepLeftover(ctx: Ctx, stage: string, specMd: string): boolean {
  const dir = ctx.projectDir;
  const file = tasksPath(dir, stage);
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf8");
  const reject = lastReject(ctx.run);
  const rejected =
    reject !== null && (reject.planSha256 !== undefined ? reject.planSha256 === planSha256(text) : statSync(file).mtimeMs <= Date.parse(reject.at));
  if (!rejected && typeof parsePlan(text, specMd) !== "string") {
    const gate = lastPlanGate(ctx.run);
    const since = gate === undefined ? null : Date.parse(gate.at);
    ctx.run.humanDecisions.push(...(lastCallOutput(ctx, "plan", parsePlanOut, since)?.needsHumanDecision ?? []));
    return true;
  }
  deletePlan(dir, stage);
  return false;
}

/** Writes the checked plan as `tasks.json` (AC-12): the role has no write tool, since Claude Code guards `.claude/`. */
function writePlan(file: string, stage: string, tasks: PlanTask[]): void {
  mkdirSync(dirname(file), { recursive: true });
  const out = tasks.map((t) => ({
    id: t.id,
    ac: t.ac,
    tier: t.tier,
    complexity: t.complexity,
    ...(t.splitReason !== undefined ? { splitReason: t.splitReason } : {}),
    desc: t.desc,
    verify: t.verify,
    passes: false,
  }));
  writeFileSync(file, JSON.stringify({ stage, tasks: out }, null, 2) + "\n");
}

/**
 * Runs the plan role, checks its tasks as a valid plan in bounds and writes them (AC-12). A violation is undone
 * and re-run once (AC-40, AC-45); a role that asks for a decision instead goes to gate:limit (AC-57).
 */
const planStep: StepHandler = async (ctx) => {
  const { run, cfg } = ctx;
  const dir = ctx.projectDir;
  // AC-52: the mark below is the run branch's HEAD; on another branch (switched while a gate waited) the undo would move the run branch.
  requireBranch(ctx, run.branch);
  // AC-49: the undo below removes everything outside .claude/tmp/, so the tree must be clean before the role.
  requireClean(dir, "before the plan role");
  const stage = stageOf(run);
  const specMd = readSpec(dir, cfg, stage);
  const file = tasksPath(dir, stage);
  if (keepLeftover(ctx, stage, specMd)) return { type: "planned" };
  const mark: RoleMark = { head: headSha(dir), branch: run.branch };
  const reject = lastReject(run);
  const base = planPrompt(dir, {
    stage,
    title: proposalOf(run).stage.title,
    comment: reject?.comment ?? null,
    map: readMapLines(scoutMapPath(ctx)),
    // allow1 AC-13: the role writes each verify from the effective list; AC-9: it hears what the last plan had refused.
    allowed: effectiveList(ctx),
    refused: reject?.refused ?? [],
  });
  const human = humanFeedback(run);
  let feedback: string | null = null;
  let last: string[] = [];
  for (let round = 0; round < 2; round++) {
    // AC-32: the denials of a call that is undone are dropped.
    const kept = run.humanDecisions.length;
    const r = await guardRole(ctx, mark, () => judgeCall(ctx, "plan", (fb) => withFeedback(base, [human, feedback, fb]), parsePlanOut));
    if (r.kind === "fuse") {
      undoGit(ctx, mark);
      return toLimit(ctx, "fuse", "plan");
    }
    const { problems, outside } = checkRole(ctx, mark, () => false);
    const plan = parsePlan(JSON.stringify({ stage, tasks: r.value.tasks }), specMd);
    // The role returns `tasks` and never sees the file, so the error names its output (it was told not to write).
    if (typeof plan === "string") problems.push(plan.replace("tasks.json needs a non-empty tasks array", "your tasks output must be a non-empty array"));
    if (problems.length === 0 && typeof plan !== "string") {
      writePlan(file, stage, plan);
      run.humanDecisions.push(...r.value.needsHumanDecision);
      return { type: "planned" };
    }
    undoOutside(ctx, mark, outside);
    deletePlan(dir, stage);
    if (typeof plan === "string" && r.value.needsHumanDecision.length > 0) {
      // AC-57: the role asks instead of planning; a blind re-run would ask again.
      run.humanDecisions.push(...r.value.needsHumanDecision);
      return toLimit(ctx, "decision", "plan");
    }
    run.humanDecisions.length = kept;
    last = problems;
    feedback = boundsFeedback("plan", problems);
    ctx.out(`plan: ${problems.join("; ")}.${round === 0 ? " Undone; running plan once more." : ""}`);
  }
  throw new RunError(`The plan role failed twice (${last.join("; ")}). The run stays at plan; ${resumeHint(run.id)} tries again.`, 1);
};

/** A broken allow list check: exit 1 with `next` kept and the resume hint (allow1 AC-5). */
const allowFailed = (ctx: Ctx, why: string): RunError => new RunError(checkFailed(why, resumeHint(ctx.run.id)), 1);

/** `allowed --list`: the effective list (allow1 AC-13). */
function effectiveList(ctx: Ctx): string[] {
  const list = allowedList(ctx.projectDir);
  if (list.kind === "failed") throw allowFailed(ctx, list.why);
  return list.entries;
}

/**
 * The plan as the card shows it: its tasks, the refusal of each refused verify by task id (`<reason>: <text>`), and
 * the effective list when any verify is refused (allow1 AC-8, AC-9).
 */
interface PlanView {
  tasks: PlanTask[];
  refused: Map<string, string>;
  entries: string[];
}

function planView(ctx: Ctx, tasks: PlanTask[]): PlanView {
  const refused = new Map<string, string>();
  for (const t of tasks) {
    const r = checkAllowed(ctx.projectDir, t.verify);
    if (r.kind === "failed") throw allowFailed(ctx, r.why);
    if (r.kind === "refused") refused.set(t.id, r.why);
  }
  return { tasks, refused, entries: refused.size > 0 ? effectiveList(ctx) : [] };
}

/** `<id>: <reason>: <text>` for each refused verify: the reject's record and the plan role's prompt (allow1 AC-9). */
const refusedItems = (view: PlanView): string[] => [...view.refused].map(([id, why]) => `${id}: ${why}`);

const NO_APPROVE = "This plan has refused verify commands: answer r (reject, then a comment) or c (cancel).";

/** `AC-1,3,5`: the ids with the `AC-` prefix written once (AC-68). */
export function criteriaText(ids: string[]): string {
  return ids.map((id, i) => (i === 0 ? id : id.replace(/^AC-/, ""))).join(",");
}

/**
 * The plan-approve card: each task's tier, model, risky mark, criteria, description and verify (AC-12, AC-13, AC-68).
 * A refused verify has its refusal under it, and the card offers only reject and cancel (allow1 AC-8).
 */
function planCard(ctx: Ctx, stage: string, view: PlanView, text: string): CardInput {
  const { tasks, refused } = view;
  const specMd = readSpec(ctx.projectDir, ctx.cfg, stage);
  const f = new Facts();
  for (const t of tasks) {
    const info = planTaskInfo(t, specMd);
    const route = implementRoute(ctx.cfg.routing, info, { ...newTask(t.id), attempts: 1 });
    const split = t.tier === "L" ? ` · not split: ${splitText(t.splitReason ?? "")}` : "";
    f.add(`${t.id}  ${t.tier} · ${t.complexity} -> ${route.model} · ${route.effort}${info.risky ? " · risky" : ""}${split} · ${criteriaText(t.ac)}   ${t.desc}`);
    f.whole(`      verify: ${t.verify}`);
    const why = refused.get(t.id);
    if (why !== undefined) {
      f.whole(`      refused: ${why}`);
    } else if (/\$\(|`/.test(t.verify)) {
      // AC-77: Claude Code allows no command substitution by a rule, so --allowedTools never lets implement run it.
      f.whole("      note: implement cannot run this verify itself (Claude Code does not allow command substitution by a rule); the driver's checks still run it");
    }
  }
  if (refused.size > 0) f.whole(`${refused.size} verify command(s) are refused by the allow list; the plan cannot be approved.`);
  f.add(`full task text: ${relative(ctx.projectDir, tasksPath(ctx.projectDir, stage))}`, `branch: ${ctx.run.branch}`);
  // AC-81: the work time this plan should take, from the earlier runs in this repo.
  const e = estimate(ctx.projectDir, ctx.run, tasks.length);
  ctx.run.estimateSec = e?.sec ?? null;
  f.add(estimateText(e));
  f.whole(...decisionFacts(ctx));
  const reject = { ...A.reject, label: "reject (a comment follows; the plan is redone)" };
  const prompt =
    refused.size > 0
      ? { text: "reject the plan (refused verify commands cannot be approved), or cancel", default: null, answers: [reject, A.cancel] }
      : { text: "approve the plan; each verify runs as written", default: null, answers: [A.approve, reject, A.cancel] };
  return {
    gate: "plan-approve",
    title: `Plan ${stage}: ${tasks.length} task(s)`,
    facts: f.list,
    keep: f.keep,
    prompts: [prompt],
    source: cardSource(ctx, text, view),
    hint: resumeHint(ctx.run.id),
  };
}

/** A splitReason on one line: each whitespace run is one space, other control chars are `?` (effort1 AC-8). */
function splitText(s: string): string {
  return s.replace(/\s+/g, " ").replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");
}

/**
 * The card's source: tasks.json and the 11 routes this process read, so a routing edit is a changed plan (effort1
 * AC-21). When a verify is refused, also the effective list, so an entry added while the gate waits rebuilds the card
 * (allow1 AC-9). With no refusal the list is left out: the card does not depend on it, and a narrowed list that
 * refuses a verify adds it, so that card changes too.
 */
function cardSource(ctx: Ctx, text: string, view: PlanView): string {
  const r = ctx.cfg.routing;
  const routes = [r.S.low, r.S.medium, r.S.high, r.M.low, r.M.medium, r.M.high, r.L.low, r.L.medium, r.L.high, r.retry, r.risky];
  const list = view.refused.size > 0 ? `\nallow list:\n${view.entries.join("\n")}` : "";
  return sha256(`${text}\n${routes.join("\n")}${list}`);
}

/** The plan on disk now: readPlan first, so a plan removed while the gate waited is its clean refusal, not a crash. */
function planNow(ctx: Ctx, stage: string): { view: PlanView; text: string } {
  const tasks = readPlan(ctx.projectDir, ctx.cfg, stage, ctx.run.id, ctx.run.specApproved);
  const text = readFileSync(tasksPath(ctx.projectDir, stage), "utf8");
  return { view: planView(ctx, tasks), text };
}

/**
 * Shows the plan card; a kept card for another tasks.json is rebuilt, and under `--answer` that is a refusal,
 * so the human approves only the verify commands the card showed (AC-68).
 */
function planShown(ctx: Ctx, stage: string): PlanView {
  const { view, text } = planNow(ctx, stage);
  const kept = ctx.run.card;
  const changed = kept !== null && kept.gate === "plan-approve" && kept.source !== cardSource(ctx, text, view);
  showCard(ctx, planCard(ctx, stage, view, text));
  if (changed && ctx.answering) throw new GateChanged(resumeHint(ctx.run.id));
  return view;
}

/** The card source now (AC-68, allow1 AC-9). */
function planSource(ctx: Ctx, stage: string): string {
  const { view, text } = planNow(ctx, stage);
  return cardSource(ctx, text, view);
}

/** Approve, reject or cancel the plan (AC-12, AC-13, AC-14). */
const planApproveGate: StepHandler = async (ctx) => {
  const { run } = ctx;
  const dir = ctx.projectDir;
  const stage = stageOf(run);
  // AC-88: the plan is approved only against the approved spec.
  if (specChanged(ctx)) return toSpecApprove(ctx);
  let view = planShown(ctx, stage);
  for (;;) {
    const a = await ask(ctx, "plan> ");
    if (a === null) return NO_INPUT;
    const s = a.trim();
    if ((s === "a" || s === "r" || s.startsWith("r ")) && specChanged(ctx)) return toSpecApprove(ctx);
    if ((s === "a" || s === "r" || s.startsWith("r ")) && run.card?.source !== planSource(ctx, stage)) {
      // The plan (or, with a refused verify, the allow list) changed while the gate waited: show the new card first (AC-68, allow1 AC-9).
      view = planShown(ctx, stage);
      continue;
    }
    if (s === "a" && view.refused.size > 0) {
      // allow1 AC-9: a refused verify is never approved; under --answer this is an invalid answer.
      invalid(ctx, NO_APPROVE);
      continue;
    }
    if (s === "a") {
      recordGate(ctx, "gate:plan-approve", "approve");
      run.tasks = view.tasks.map((t) => newTask(t.id));
      return { type: "approve" };
    }
    if (s === "c") {
      recordGate(ctx, "gate:plan-approve", "cancel");
      return { type: "cancel" };
    }
    if (s === "r" || s.startsWith("r ")) {
      const c = await comment(ctx, s);
      if (c === null) return NO_INPUT;
      // The rejected plan's hash marks a leftover copy of it after a kill (keepLeftover).
      // allow1 AC-9: the refusals go with the reject, so the plan role's next prompt names them.
      const refused = refusedItems(view);
      recordGate(ctx, "gate:plan-approve", "reject", c, {
        planSha256: planSha256(readFileSync(tasksPath(dir, stage), "utf8")),
        ...(refused.length > 0 ? { refused } : {}),
      });
      // The reject and `next` go to disk before the plan is deleted, so a kill in between re-plans (keepLeftover).
      const reject: StepEvent = { type: "reject" };
      const t = transition(run.next, reject, run.returnTo);
      writeRun(dir, { ...run, next: t.next, status: t.status, card: null });
      deletePlan(dir, stage);
      return reject;
    }
    invalid(ctx, view.refused.size > 0 ? "Answer r (reject, then a comment) or c (cancel)." : "Answer a (approve), r (reject, then a comment) or c (cancel).");
  }
};

export const planHandlers = { plan: planStep, "gate:plan-approve": planApproveGate };
