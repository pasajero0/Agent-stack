/**
 * gate:plan-approve and its card. Spec: docs/specs/v04/SPEC.md, AC-12, AC-13, AC-14, AC-68, AC-88; allow1 AC-8,
 * AC-9; effort1 AC-8, AC-21; replan1 AC-5, AC-6, AC-14.
 */
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { checkAllowed } from "../../allow-list.js";
import { writeRun } from "../../store.js";
import { A, decisionFacts, Facts, GateChanged, invalid, sha256, showCard, type CardInput } from "../card.js";
import { Interrupted, newTask, resumeHint, type Ctx, type StepHandler } from "../context.js";
import { driverCheck } from "../driver-check.js";
import { approvePlanOnly } from "../plan-commit.js";
import { deletePlan, planPath, planSha256, readPlan, readSpec, type PlanSubtask } from "../plan-file.js";
import { approveReplan } from "../replan.js";
import { specChanged, toSpecApprove } from "../spec-change.js";
import { allowFailed, effectiveList, implementRoute, planTaskInfo } from "../plan-helpers.js";
import { stageOf } from "../spec-helpers.js";
import { estimate, estimateText } from "../timing.js";
import { transition, type StepEvent } from "../transitions.js";
import { ask, comment, NO_INPUT, recordGate } from "./common.js";

/**
 * The plan as the card shows it: its tasks, the refusal of each refused verify by task id (`<reason>: <text>`), and
 * the effective list when any verify is refused (allow1 AC-8, AC-9).
 */
interface PlanView {
  tasks: PlanSubtask[];
  refused: Map<string, string>;
  entries: string[];
}

function planView(ctx: Ctx, tasks: PlanSubtask[]): PlanView {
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

/** vitest options that take the next word as their value (the `--opt=value` form is one word). */
const VALUE_OPTIONS = new Set(["-t", "--testNamePattern", "-r", "--root", "-c", "--config", "--reporter", "--outputFile", "--project", "--dir", "--environment", "--pool", "--shard", "--mode"]);

/** Splits a shell line on `&&`, `||`, `;`, `|` outside quotes; words lose their quotes. */
function shellSegments(line: string): string[][] {
  const segs: string[][] = [[]];
  let word = "";
  let has = false;
  let quote = "";
  const endWord = (): void => {
    if (has) (segs[segs.length - 1] as string[]).push(word);
    word = "";
    has = false;
  };
  for (const c of line) {
    if (quote) {
      if (c === quote) quote = "";
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      has = true;
    } else if (c === "&" || c === "|" || c === ";") {
      endWord();
      if ((segs[segs.length - 1] as string[]).length > 0) segs.push([]);
    } else if (/\s/.test(c)) endWord();
    else {
      word += c;
      has = true;
    }
  }
  endWord();
  return segs;
}

/** Q2: true when a verify runs a whole test folder or the full suite (`pnpm test`, `test:fast`, `vitest run` on no file). */
export function isWideVerify(verify: string): boolean {
  for (const words of shellSegments(verify)) {
    if (/^(?:pnpm|npm|yarn)$/.test(words[0] ?? "") && words.some((w) => /^test(?::[\w-]+)?$/.test(w))) return true;
    if (words.some((w) => /^test:[\w-]+$/.test(w))) return true;
    const i = words.indexOf("vitest");
    if (i >= 0 && words[i + 1] === "run") {
      const args: string[] = [];
      const rest = words.slice(i + 2);
      for (let j = 0; j < rest.length; j++) {
        const w = rest[j] as string;
        if (!w.startsWith("-")) args.push(w);
        else if (VALUE_OPTIONS.has(w)) j++;
      }
      if (args.length === 0 || args.some((a) => !/\.(?:test|spec)\.[a-z]+$/.test(a))) return true;
    }
  }
  return false;
}

/** Q2: true when a verify checks that a file is absent (`test ! -f x`, `! test -e x`, `[ ! -f x ]`). */
export function checksAbsent(verify: string): boolean {
  return /(?:\btest|\[)\s+!\s+-[fe]\b/.test(verify) || /(?:^|[\s;&|])!\s+(?:test|\[)\s+-[fe]\b/.test(verify);
}

const NO_APPROVE = "This plan has refused verify commands: answer r (reject, then a comment) or c (cancel).";

/** `AC-1,3,5`: the ids with the `AC-` prefix written once (AC-68). */
export function criteriaText(ids: string[]): string {
  return ids.map((id, i) => (i === 0 ? id : id.replace(/^AC-/, ""))).join(",");
}

/**
 * The plan-approve card: each task's tier, model, risky mark, criteria, description and verify (AC-12, AC-13, AC-68).
 * A refused verify has its refusal under it, and the card offers only reject and cancel (allow1 AC-8).
 */
function planCard(ctx: Ctx, stage: string, view: PlanView, text: string, green: Set<string>): CardInput {
  const { tasks, refused } = view;
  const specMd = readSpec(ctx.projectDir, ctx.cfg, stage);
  const f = new Facts();
  const kept = keptLines(ctx, tasks);
  for (const t of tasks) {
    const line = kept.get(t.id);
    if (line !== undefined) {
      f.add(line);
      continue;
    }
    const info = planTaskInfo(t, specMd);
    const route = implementRoute(ctx.cfg.routing, info, { ...newTask(t.id), attempts: 1 });
    const split = t.tier === "L" ? ` · not split: ${splitText(t.splitReason ?? "")}` : "";
    f.add(`${t.id}  ${t.tier} · ${t.complexity} -> ${route.model} · ${route.effort}${info.risky ? " · risky" : ""}${split} · ${criteriaText(t.ac)}   ${t.desc}`);
    f.whole(`      verify: ${t.verify}`);
    if (green.has(t.id)) f.whole("      plan defect: this verify is already green on the base tree, before any work; it cannot show the task's work");
    if (isWideVerify(t.verify)) f.whole(`      warning: ${t.id} verify runs a whole test folder or the full suite; narrow it to the task's own test files (the driver runs the wide suites at the final check and measure)`);
    if (checksAbsent(t.verify)) f.whole(`      warning: ${t.id} verify checks that a file is absent; roles cannot delete files, so mark the file for deletion instead`);
    const why = refused.get(t.id);
    if (why !== undefined) {
      f.whole(`      refused: ${why}`);
    } else if (/\$\(|`/.test(t.verify)) {
      // AC-77: Claude Code allows no command substitution by a rule, so --allowedTools never lets implement run it.
      f.whole("      note: implement cannot run this verify itself (Claude Code does not allow command substitution by a rule); the driver's checks still run it");
    }
  }
  if (refused.size > 0) f.whole(`${refused.size} verify command(s) are refused by the allow list; the plan cannot be approved.`);
  const marker = ctx.run.replan;
  if (marker?.patch != null && marker.task !== null) f.add(`work of ${marker.task} saved in ${marker.patch}`);
  f.add(`full task text: ${relative(ctx.projectDir, planPath(ctx.projectDir, stage))}`, `branch: ${ctx.run.branch}`);
  // AC-81: the work time this plan should take, from the earlier runs in this repo.
  const e = estimate(ctx.projectDir, ctx.run, tasks.length);
  // A plan run implements nothing: the card shows the estimate, but the run's own estimate stays empty (ADR 0016).
  ctx.run.estimateSec = ctx.run.mode === "plan" ? null : (e?.sec ?? null);
  f.add(estimateText(e));
  f.whole(...decisionFacts(ctx));
  const reject = { ...A.reject, label: "reject (a comment follows; the plan is redone)" };
  const prompt =
    refused.size > 0
      ? { text: "reject the plan (refused verify commands cannot be approved), or cancel", default: null, answers: [reject, A.cancel] }
      : { text: "approve the plan; each verify runs as written", default: null, answers: [A.approve, reject, A.cancel] };
  return {
    gate: "plan-approve",
    title: ctx.run.replan === undefined ? `Plan ${stage}: ${tasks.length} task(s)` : `Plan ${stage}: replan · ${tasks.length - kept.size} new, ${doneCount(kept)} done`,
    facts: f.list,
    keep: f.keep,
    prompts: [prompt],
    source: cardSource(ctx, text, view),
    hint: resumeHint(ctx.run.id),
  };
}

/**
 * After a replan (marker set): the card line of each done and deferred sub-task by id (replan1 AC-5). A done one is
 * `<id> done (<sha7>)`, or `(empty)` for an empty commit; a deferred one is `<id> deferred (kept)`. Empty with no marker.
 */
function keptLines(ctx: Ctx, tasks: PlanSubtask[]): Map<string, string> {
  const lines = new Map<string, string>();
  if (ctx.run.replan === undefined) return lines;
  for (const t of tasks) {
    const rec = ctx.run.tasks.find((x) => x.id === t.id);
    if (rec === undefined) continue;
    if (rec.deferred !== undefined) lines.set(t.id, `${t.id} deferred (kept)`);
    else if (rec.commit !== null) lines.set(t.id, `${t.id} done (${rec.commit === "empty" ? "empty" : rec.commit.slice(0, 7)})`);
  }
  return lines;
}

const doneCount = (kept: Map<string, string>): number => [...kept.values()].filter((l) => l.includes(" done (")).length;

/** A splitReason on one line: each whitespace run is one space, other control chars are `?` (effort1 AC-8). */
function splitText(s: string): string {
  return s.replace(/\s+/g, " ").replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");
}

/**
 * The card's source: the plan file and the 11 routes this process read, so a routing edit is a changed plan (effort1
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

/**
 * Q1: each sub-task's verify once on the base tree, before the card. A verify that is green with no work done is a
 * plan defect: it cannot show the task's work. A refused, empty, timed-out or red verify is not marked.
 */
async function greenOnBase(ctx: Ctx, view: PlanView): Promise<Set<string>> {
  const green = new Set<string>();
  const kept = keptLines(ctx, view.tasks);
  for (const t of view.tasks) {
    if (kept.has(t.id) || view.refused.has(t.id) || t.verify.trim() === "") continue;
    // Through `verify --dry`, as the start check does: guarded like any verify, and nothing is recorded (AC-63).
    const r = await driverCheck(ctx, `.claude/bin/verify --dry ${t.id}`, `${t.id} verify`);
    if (r.aborted) throw new Interrupted();
    if (!r.skipped && !r.timedOut && r.exit === 0) green.add(t.id);
  }
  return green;
}

/** The plan on disk now: readPlan first, so a plan removed while the gate waited is its clean refusal, not a crash. */
function planNow(ctx: Ctx, stage: string): { view: PlanView; text: string } {
  const tasks = readPlan(ctx.projectDir, ctx.cfg, stage, ctx.run.id, ctx.run.specApproved);
  const text = readFileSync(planPath(ctx.projectDir, stage), "utf8");
  return { view: planView(ctx, tasks), text };
}

/**
 * Shows the plan card; a kept card for another plan text is rebuilt, and under `--answer` that is a refusal,
 * so the human approves only the verify commands the card showed (AC-68).
 */
async function planShown(ctx: Ctx, stage: string): Promise<PlanView> {
  const { view, text } = planNow(ctx, stage);
  const kept = ctx.run.card;
  const changed = kept !== null && kept.gate === "plan-approve" && kept.source !== cardSource(ctx, text, view);
  showCard(ctx, planCard(ctx, stage, view, text, await greenOnBase(ctx, view)));
  if (changed && ctx.answering) throw new GateChanged(resumeHint(ctx.run.id));
  return view;
}

/** The card source now (AC-68, allow1 AC-9). */
function planSource(ctx: Ctx, stage: string): string {
  const { view, text } = planNow(ctx, stage);
  return cardSource(ctx, text, view);
}

/** Approve, reject or cancel the plan (AC-12, AC-13, AC-14). */
export const planApproveGate: StepHandler = async (ctx) => {
  const { run } = ctx;
  const dir = ctx.projectDir;
  const stage = stageOf(run);
  // AC-88: the plan is approved only against the approved spec.
  if (specChanged(ctx)) return toSpecApprove(ctx);
  let view = await planShown(ctx, stage);
  for (;;) {
    const a = await ask(ctx, "plan> ");
    if (a === null) return NO_INPUT;
    const s = a.trim();
    if ((s === "a" || s === "r" || s.startsWith("r ")) && specChanged(ctx)) return toSpecApprove(ctx);
    if ((s === "a" || s === "r" || s.startsWith("r ")) && run.card?.source !== planSource(ctx, stage)) {
      // The plan (or, with a refused verify, the allow list) changed while the gate waited: show the new card first (AC-68, allow1 AC-9).
      view = await planShown(ctx, stage);
      continue;
    }
    if (s === "a" && view.refused.size > 0) {
      // allow1 AC-9: a refused verify is never approved; under --answer this is an invalid answer.
      invalid(ctx, NO_APPROVE);
      continue;
    }
    // ADR 0016: in plan mode the approval ends the run with the commit of the spec and the plan.
    if (s === "a" && run.mode === "plan") return approvePlanOnly(ctx, stage, view.tasks);
    if (s === "a") {
      recordGate(ctx, "gate:plan-approve", "approve");
      // replan1 AC-6, AC-14: a replanned plan keeps the done and deferred records.
      if (run.replan !== undefined) return approveReplan(ctx, stage, view.tasks);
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
        planSha256: planSha256(readFileSync(planPath(dir, stage), "utf8")),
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
