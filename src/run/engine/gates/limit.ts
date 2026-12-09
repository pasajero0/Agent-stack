/**
 * gate:limit and its card. Spec: AC-16, AC-31, AC-35, AC-38, AC-57, AC-62, AC-64, AC-66, AC-68; allow1 AC-10,
 * AC-11; defer1 AC-1, AC-3, AC-7, AC-8, AC-9, AC-13; Q1.
 */
import { allowedList, checkFailed, listSource } from "../../allow-list.js";
import { loadRunConfig } from "../../config.js";
import { RunError } from "../../errors.js";
import type { LimitReason, RunFile, CycleRecord } from "../../types.js";
import { defersOffered, invalidLimitText, limitAnswers, limitPrompt, refusedFacts } from "./limit-card.js";
import { planName, requirePlanOnResume } from "../plan-file.js";
import { decisionFacts, Facts, invalid, readLine, showCard, type CardInput } from "../card.js";
import { resumeHint, type Ctx, type StepHandler } from "../context.js";
import { parseNext, taskNext, type StepEvent } from "../transitions.js";
import { deferAnswer, isDeferAnswer, resumeDefer } from "../defer.js";
import { isReplaceAnswer, replaceVerifyAnswer } from "../replace-verify.js";
import { ask, comment, costText, NO_INPUT, recordGate } from "./common.js";

export { limitAnswers };

/** The gate:limit card (AC-31, AC-35, AC-38, AC-57, AC-64, AC-66, AC-68). */
function limitCard(ctx: Ctx): CardInput {
  const { run } = ctx;
  const back = run.returnTo;
  const task = back ? parseNext(back).task : null;
  const reason = run.limitReason ?? "attempts";
  const f = new Facts();
  const plan = planName(ctx.projectDir, run.stage);
  if (back) f.add(`Stopped before ${back}.`);
  if (reason === "refused-command" && run.refused !== undefined) {
    // allow1 AC-10: the list as it is now; a check that fails here exits 1 with next kept (AC-5).
    const list = allowedList(ctx.projectDir);
    if (list.kind === "failed") throw new RunError(checkFailed(list.why, resumeHint(run.id)), 1);
    f.whole(...refusedFacts(run.refused, list.entries, listSource(ctx.projectDir), plan));
  }
  if (reason === "load" && run.loadStop !== undefined) {
    const s = run.loadStop;
    f.whole(`Load: ${s.load} after ${Math.round(s.waitedSec / 60)} min of waiting; run.maxLoad ${s.maxLoad}, run.loadResume ${s.loadResume} (gates.json).`);
  }
  const t = run.tasks.find((x) => x.id === task);
  if (t) {
    // cycle1 AC-9: the limit is run.attempts of gates.json in both modes.
    f.add(`${t.id}: attempts ${t.attempts} of ${ctx.cfg.attempts}`);
    if (t.lastFeedback) f.whole(`Last feedback:\n${t.lastFeedback}`);
  }
  const scope = { mode: run.mode, task, titles: reason === "test-conflict" && (t?.conflictChanges?.length ?? 0) > 0 };
  if (t && defersOffered(reason, scope)) {
    // defer1 AC-7: the verify as it is now, kept whole, and each change the human made.
    f.whole(`${t.id} verify: ${ctx.mode.taskInfo(ctx, t.id).verify}`);
    for (const c of t.verifyChanges ?? []) f.whole(`verify replaced ${c.at}: ${c.from} → ${c.to}`);
  }
  f.whole(...decisionFacts(ctx));
  f.whole(`Usage: ${costText(run)}`);
  const p = limitPrompt(reason, ctx.cfg.routing, { ...scope, plan });
  return {
    gate: "limit",
    title: `Stopped: ${reason}`,
    facts: f.list,
    keep: f.keep,
    prompts: [{ text: p.text, default: null, answers: p.answers }],
    hint: resumeHint(run.id),
  };
}

/** A raised fuse from `f <n>`, or an error text (AC-31). */
function raise(run: RunFile, answer: string): RunFile["fuse"] | string {
  const m = /^f\s+([0-9]+(?:\.[0-9]+)?)$/.exec(answer);
  const n = m ? Number(m[1]) : NaN;
  const f = run.fuse;
  if (!Number.isFinite(n) || f === "off") return "Answer f <n> or c.";
  if ("calls" in f) {
    if (!Number.isInteger(n) || n <= run.calls) return `The calls limit must be a whole number above ${run.calls} (used).`;
    return { calls: n };
  }
  // AC-62: name the calls whose cost is unknown, since the used amount is then too low.
  const unknown = run.costUnknownCalls > 0 ? `; plus ${run.costUnknownCalls} call(s) with unknown cost` : "";
  if (n <= run.costUsd) return `The dollar limit must be above $${run.costUsd.toFixed(4)} (used${unknown}).`;
  return { usd: n };
}

/** The stops where `v` (fixed by hand) is offered (Q1). */
const HAND_FIX: readonly LimitReason[] = ["attempts", "blocked", "review-loop"];

/** Q1: the human's answer joins the task's list; checks and review never write it. */
function keepAnswer(t: CycleRecord, answer: string): void {
  t.humanAnswers = [...(t.humanAnswers ?? []), answer];
}

export const limitGate: StepHandler = async (ctx) => {
  // defer1 AC-13: a deferral recorded before a kill or a failure is finished without asking.
  const deferred = resumeDefer(ctx);
  if (deferred !== null) return deferred;
  showCard(ctx, limitCard(ctx));
  const { run } = ctx;
  for (;;) {
    const a = await ask(ctx, "limit> ");
    if (a === null) return NO_INPUT;
    const s = readLine(ctx, a.trim());
    if (s === null) continue;
    if (s === "c") {
      recordGate(ctx, "gate:limit", "cancel", null, { reason: run.limitReason ?? undefined });
      return { type: "cancel" };
    }
    if (run.limitReason === "fuse") {
      const f = raise(run, s);
      if (typeof f === "string") {
        invalid(ctx, f);
        continue;
      }
      run.fuse = f;
      recordGate(ctx, "gate:limit", "raise", s.slice(1).trim(), { reason: "fuse" });
      return { type: "resume" };
    }
    if (run.limitReason === "decision" && (s === "r" || s.startsWith("r "))) {
      // AC-57: the answer goes to the role; attempts and the fuse are unchanged.
      const c = await comment(ctx, s);
      if (c === null) return NO_INPUT;
      // recordGate clears humanDecisions, so the questions are kept in the record for the retried role.
      recordGate(ctx, "gate:limit", "retry", c, { asked: [...run.humanDecisions], reason: "decision" });
      return { type: "resume" };
    }
    if (run.limitReason === "test-conflict" && s.startsWith("a ") && s.slice(1).trim() !== "") {
      const id = run.returnTo ? parseNext(run.returnTo).task : null;
      const t = run.tasks.find((x) => x.id === id);
      if (t && (t.conflictChanges?.length ?? 0) > 0) {
        // Q1: exactly the titles on the card; the reason is in the gate record; no attempt is counted.
        for (const c of t.conflictChanges ?? []) if (!t.allowedChanges.includes(c)) t.allowedChanges.push(c);
        delete t.conflictChanges;
        run.returnTo = taskNext("checks", t.id);
        recordGate(ctx, "gate:limit", "allow", s.slice(1).trim(), { reason: "test-conflict" });
        return { type: "resume" };
      }
    }
    if (run.limitReason === "test-conflict" && (s === "r" || s.startsWith("r "))) {
      // AC-64: the answer goes to implement with the conflict; no attempt is counted, so the model stays.
      const c = await comment(ctx, s, "answer for the implementer> ");
      if (c === null) return NO_INPUT;
      const task = run.returnTo ? parseNext(run.returnTo).task : null;
      const t = run.tasks.find((x) => x.id === task);
      if (t) {
        keepAnswer(t, c);
        delete t.conflictChanges; // Q1: a later card shows its own titles
      }
      recordGate(ctx, "gate:limit", "retry", c, { reason: "test-conflict" });
      return { type: "resume" };
    }
    if (run.limitReason === "refused-command") {
      if (s !== "r") {
        invalid(ctx, "Answer r (retry) or c (cancel).");
        continue;
      }
      // allow1 AC-11: gates.json and the plan file are read again, so the human's hand fix counts; a file that cannot be
      // read exits 1 here with next kept. No attempt is counted; the loop removes `refused`.
      ctx.cfg = loadRunConfig(ctx.projectDir);
      requirePlanOnResume(ctx.projectDir, ctx.cfg, run);
      recordGate(ctx, "gate:limit", "retry", null, { reason: "refused-command" });
      return { type: "resume" };
    }
    if (run.limitReason === "network" || run.limitReason === "load") {
      // Q1: the same call again (load: the same step, the load read again); no attempt is counted.
      if (s !== "r") {
        invalid(ctx, "Answer r (retry) or c (cancel).");
        continue;
      }
      recordGate(ctx, "gate:limit", "retry", null, { reason: run.limitReason });
      return { type: "resume" };
    }
    if (run.limitReason === "tests-changed") {
      const ev = await testsChangedAnswer(ctx, s);
      if (ev !== null) return ev;
      invalid(ctx, "Answer a (allow), r (retry, then a comment) or c (cancel).");
      continue;
    }
    const task = run.returnTo ? parseNext(run.returnTo).task : null;
    const t = run.tasks.find((x) => x.id === task);
    if (s === "r" || s.startsWith("r ")) {
      // A retry is a new attempt, so it runs on the retry route of the routing (AC-16, AC-31, effort1 AC-11).
      // Q1: text after r is kept with the task's other answers.
      const c = s.slice(1).trim();
      if (t) {
        t.attempts += 1;
        if (c !== "") keepAnswer(t, c);
      }
      recordGate(ctx, "gate:limit", "retry", c === "" ? null : c, { reason: run.limitReason ?? undefined });
      return { type: "resume" };
    }
    if (s === "v" && t && run.limitReason !== null && HAND_FIX.includes(run.limitReason)) {
      // Q1: the human fixed the task by hand. No implement call and no attempt; the checks run next, and a red
      // check stops here again (handFix tells the checks step).
      run.handFix = run.limitReason;
      run.returnTo = taskNext("checks", t.id);
      recordGate(ctx, "gate:limit", "fixed", null, { reason: run.limitReason });
      return { type: "resume" };
    }
    if (isDeferAnswer(s) && t && run.limitReason !== null && defersOffered(run.limitReason, { mode: run.mode, task })) {
      // defer1 AC-1, AC-8: a refusal returns null at a terminal and asks again.
      const ev = deferAnswer(ctx, t, s);
      if (ev !== null) return ev;
      continue;
    }
    if (isReplaceAnswer(s) && t && run.limitReason !== null && defersOffered(run.limitReason, { mode: run.mode, task })) {
      // defer1 AC-3, AC-9: a refusal returns null at a terminal and asks again; a failed allow list check exits 1.
      const ev = replaceVerifyAnswer(ctx, t, s);
      if (ev !== null) return ev;
      continue;
    }
    invalid(ctx, invalidLimitText(run.limitReason, { mode: run.mode, task, titles: run.limitReason === "test-conflict" && (t?.conflictChanges?.length ?? 0) > 0 }));
  }
};

/**
 * gate:limit (tests changed), AC-66: `a` allows exactly the changes listed, and the checks run; `r` and a
 * comment send the task back to implement as a new attempt. Null for any other answer.
 */
async function testsChangedAnswer(ctx: Ctx, s: string): Promise<StepEvent | null> {
  const { run } = ctx;
  const id = run.returnTo ? parseNext(run.returnTo).task : null;
  const t = run.tasks.find((x) => x.id === id);
  if (!t) throw new Error(`gate:limit (tests-changed) has no task`);
  if (s === "a") {
    // Exactly what was listed: a change made while the gate waited stops again at the checks.
    for (const c of t.pendingChanges) if (!t.allowedChanges.includes(c)) t.allowedChanges.push(c);
    t.pendingChanges = [];
    recordGate(ctx, "gate:limit", "allow", null, { reason: "tests-changed" });
    return { type: "resume" };
  }
  if (s !== "r" && !s.startsWith("r ")) return null;
  const c = await comment(ctx, s);
  if (c === null) return NO_INPUT;
  t.attempts += 1;
  t.keptRoute = (t.keptRoute ?? 0) + 1; // Q1: the change of a test is not the model's weakness
  t.pendingChanges = [];
  keepAnswer(t, c);
  run.returnTo = taskNext("implement", t.id);
  recordGate(ctx, "gate:limit", "retry", c, { reason: "tests-changed" });
  return { type: "resume" };
}
