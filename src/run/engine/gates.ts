/**
 * gate:accept and gate:limit, and the texts the run prints. Spec: "Gate input", AC-21, AC-22, AC-28, AC-29,
 * AC-31, AC-32, AC-46, AC-56. Task-mode gates (T9) reuse `ask`, `recordGate` and `showDecisions`.
 */
import { allowedList, checkFailed, listSource } from "../allow-list.js";
import { type CheckRun } from "../checks.js";
import { loadRunConfig } from "../config.js";
import { RunError } from "../errors.js";
import { diffStat, dirtyPaths, git, headSha } from "../git.js";
import type { AnswerSource, GateRecord, LimitReason, MeasureResult, Measures, RunFile, RunTask } from "../types.js";
import { measureLine } from "./measure.js";
import { defersOffered, invalidLimitText, limitAnswers, limitPrompt, refusedFacts } from "./limit-prompt.js";
import { requirePlanOnResume } from "./plan-file.js";
import { timeFacts } from "./timing.js";
import { A, cardText, decisionFacts, Facts, GateChanged, invalid, sha256, showCard, type CardInput } from "./card.js";
import { fuseText } from "./call.js";
import { driverCheck, Interrupted, newTask, resumeHint, type Ctx, type StepHandler } from "./context.js";
import { timedOutError } from "./task-core.js";
import { parseNext, taskNext, type StepEvent } from "./transitions.js";
import { specChanged, toSpecApprove } from "./spec-change.js";
import { deferAnswer, isDeferAnswer, resumeDefer } from "./defer.js";
import { isReplaceAnswer, replaceVerifyAnswer } from "./replace-verify.js";
import { deferredIds, deferredLine, everyTaskDeferred, finalScope, taskCount } from "./accept-card.js";

const short = (sha: string): string => sha.slice(0, 7);

/** One prompter answer, or null for no input (the loop exits 3). The abort signal interrupts the wait. */
export async function ask(ctx: Ctx, prompt: string): Promise<string | null> {
  if (ctx.signal.aborted) throw new Interrupted();
  let onAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Interrupted());
    ctx.signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const a = await Promise.race([ctx.prompter.ask(prompt), aborted]);
    if (a !== null) ctx.answered = true;
    return a;
  } finally {
    ctx.signal.removeEventListener("abort", onAbort);
  }
}

/**
 * metrics2 D1, D8: the answer source for the gate record about to be written, then cleared. A record made without
 * an answer read since the last one (gate:spec-merge `merged`) gets none: the driver never guesses.
 */
export function answerSourceOf(ctx: Ctx): AnswerSource {
  const answered = ctx.answered === true;
  ctx.answered = false;
  const s = ctx.answerSource;
  if (!answered || s === undefined) return {};
  return { ...(s.by !== undefined ? { by: s.by } : {}), ...(s.ground !== undefined ? { ground: s.ground } : {}) };
}

export function recordGate(ctx: Ctx, gate: string, decision: string, comment: string | null = null, extra: Pick<GateRecord, "planSha256" | "asked" | "reason" | "head" | "refused"> = {}): void {
  // AC-70: a gate records its decision before any file is written, so extra answers refuse it here.
  const left = ctx.answering ? (ctx.prompter.left?.() ?? []) : [];
  if (left.length > 0) {
    throw new RunError(
      `Extra answers: ${left.map((a) => JSON.stringify(a)).join(", ")}. The gate at ${ctx.run.next} takes fewer, and one --resume answers one gate. Nothing was applied; the run keeps waiting.`,
      1
    );
  }
  ctx.run.gates.push({ gate, at: new Date().toISOString(), decision, comment, ...extra, ...answerSourceOf(ctx) });
  // Shown at this gate; a decision clears them (AC-32).
  ctx.run.humanDecisions = [];
}


export const NO_INPUT: StepEvent = { type: "no-input" };

/** A comment after `r`: the rest of the line, or the next non-empty answer; null for no input. */
export async function comment(ctx: Ctx, answer: string, prompt = "What should change? "): Promise<string | null> {
  let c = answer.slice(1).trim();
  while (c === "") {
    const a = await ask(ctx, prompt);
    if (a === null) return null;
    c = a.trim();
  }
  return c;
}

/**
 * The human's comment from the newest gate:limit (decision) retry: the spec or plan role gets it as "FROM THE
 * HUMAN" (AC-57). A fuse raise after it is skipped, so the answer survives a fuse stop; any other gate ends it.
 */
export function humanFeedback(run: RunFile): string | null {
  for (let i = run.gates.length - 1; i >= 0; i--) {
    const g = run.gates[i];
    // AC-87: a spec-approve reject's comment goes to the spec role's next run.
    if (g?.gate === "gate:spec-approve") return g.decision === "reject" && g.comment ? `FROM THE HUMAN: ${g.comment}` : null;
    if (g === undefined || g.gate !== "gate:limit") return null;
    if (g.decision === "raise") continue;
    // A test conflict's or tests-changed answer is implement's (AC-64, AC-66); an older record has no reason.
    if (g.decision !== "retry" || !g.comment || (g.reason !== undefined && g.reason !== "decision")) return null;
    return g.asked && g.asked.length > 0 ? `FROM THE HUMAN: you asked: ${g.asked.join("; ")}; the answer: ${g.comment}` : `FROM THE HUMAN: ${g.comment}`;
  }
  return null;
}

/** The run's cost line (AC-21, AC-23, AC-62): unknown-cost calls are named, and a dollar fuse is flagged. */
export function costText(run: RunFile): string {
  const unknown = run.costUnknownCalls > 0 ? `, ${run.costUnknownCalls} with unknown cost` : "";
  const usd = run.fuse !== "off" && "usd" in run.fuse;
  const warn = unknown !== "" && usd ? "; the dollar fuse may count too little" : "";
  return `cost $${run.costUsd.toFixed(4)} over ${run.calls} calls${unknown} (fuse ${fuseText(run.fuse)}${warn})`;
}
const cost = costText;

/** Commands that were skipped because they are empty (AC-56). */
function skipped(ctx: Ctx): string[] {
  const out = ctx.cfg.commands.test.trim() === "" ? ["base-check: the test command is empty"] : [];
  for (const t of ctx.run.tasks) for (const c of t.checks) if (c.skipped) out.push(`${t.id}: ${c.cmd}`);
  return out;
}

function commitText(c: string | null): string {
  if (c === null) return "not committed";
  return c === "empty" ? "empty (no changes, no commit)" : `commit ${short(c)}`;
}

/** The mode's final check, run once more before gate:accept (AC-21, AC-61); null when the mode has none. */
export async function finalCheck(ctx: Ctx): Promise<CheckRun | null> {
  const item = ctx.mode.finalCheck?.(ctx) ?? null;
  if (item === null) return null;
  const r = await driverCheck(ctx, item.cmd, "final verify", { final: true });
  if (r.aborted) throw new Interrupted();
  if (r.timedOut) throw timedOutError(ctx, "final check", r);
  return r;
}

/**
 * What gate:accept decides on: the HEAD commit, plus a hash of the uncommitted changes when there are any, so a
 * hand edit made while the gate waited rebuilds the card (AC-68). It is the measure source of gate:measure too.
 */
export function acceptSource(dir: string): string {
  const head = headSha(dir);
  const dirty = dirtyPaths(dir);
  if (dirty.length === 0) return head;
  // Binary and untracked content counts too; the user's diff drivers do not.
  const diff = git(dir, ["diff", "HEAD", "--binary", "--no-ext-diff", "--no-textconv", "--", ".", ":(exclude).claude/tmp"]).stdout;
  const untracked = git(dir, ["ls-files", "--others", "--exclude-standard", "-z", "--", ".", ":(exclude).claude/tmp"]).stdout.split("\0").filter((p) => p !== "");
  const blobs = untracked.length === 0 ? "" : git(dir, ["hash-object", "--stdin-paths"], untracked.join("\n")).stdout;
  return `${head}+${sha256(dirty.join("\n") + diff + untracked.join("\n") + blobs).slice(0, 12)}`;
}

/**
 * The gate:accept card (AC-21, AC-46, AC-61, AC-68); `source` is what the final check ran on. `measured` are the
 * measurements gate:measure ran on the same source, one line each (measure2 AC-2).
 */
function acceptCard(ctx: Ctx, final: Measures["final"], measured: readonly MeasureResult[]): CardInput {
  const { run } = ctx;
  const f = new Facts();
  // AC-68: the summary first, then the time and the cost, then the details.
  const commits = run.tasks.filter((t) => t.commit !== null && t.commit !== "empty").length;
  const red = run.tasks.reduce((n, t) => n + t.checks.filter((c) => !c.skipped && c.exit !== 0).length, 0);
  const finalText = final === null ? "" : ` · final check ${final.exit === 0 ? "green" : "RED"}`;
  f.add(`${run.tasks.length} task(s) · ${commits} commit(s) · checks ${red === 0 ? "green" : `${red} red`}${finalText}`);
  f.whole(...timeFacts(run));
  f.whole(`Usage: ${cost(run)}`);
  f.add(`branch: ${run.branch}`);
  if (run.baseCommit) f.whole(`Diff from ${short(run.baseCommit)}:\n${diffStat(ctx.projectDir, run.baseCommit) || "  (no changes)"}`);
  for (const t of run.tasks) {
    // A skipped command is named once, in Skipped: below.
    const checks = t.checks.filter((c) => !c.skipped).map((c) => `${c.cmd} → ${c.exit}`).join("; ");
    // A deferred task's line is whole: its patch path must not be cut.
    if (t.deferred) f.whole(deferredLine(t));
    else f.add(`${t.id}: ${commitText(t.commit)}; attempts ${t.attempts}; checks: ${checks || "none"}`);
    // Defect 56: a check that was green only on its rerun may be unstable; the human sees each one.
    for (const c of t.checks) if (c.firstExit !== undefined) f.whole(`${t.id} check passed on a second run: ${c.cmd} (first exit ${c.firstExit})`);
    for (const n of t.notes) f.add(`${t.id} note: ${n}`);
    for (const c of t.allowedChanges) f.whole(`${t.id} test change allowed: ${c}`);
    for (const c of t.passedChanges ?? []) f.whole(`${t.id} ${c}`);
  }
  if (final !== null) {
    const isRed = final.exit !== 0;
    f.add(`Final check: ${final.cmd} ${finalScope(run)} → ${final.exit}${isRed ? " RED" : ""}; on ${short(headSha(ctx.projectDir))}`);
    // A hand fix made while the gate waited is not committed: say so, or the green is taken for the branch's.
    if (dirtyPaths(ctx.projectDir).length > 0) f.add("The final check ran on uncommitted changes; the commits alone may differ.");
    if (isRed) {
      f.whole(final.tail);
      f.add("A later task broke an earlier one: r with a comment adds a fix task; a accepts a red result.");
    }
  }
  if (final === null && everyTaskDeferred(run)) f.add("Final check: none (every task is deferred)");
  // After a fix task the final check is skipped on purpose: say why and what ran instead. No colon after "check",
  // so the line is not counted as a final check result.
  const lastTask = run.tasks.at(-1);
  if (final === null && lastTask !== undefined && /^F\d+$/.test(lastTask.id)) {
    const ran = lastTask.checks.filter((c) => !c.skipped).map((c) => `${c.cmd} → ${c.exit}`).join("; ");
    f.whole(`Final check skipped after fix task ${lastTask.id}: its own checks cover every task's verify; ran instead: ${ran || "none"}`);
  }
  for (const m of measured) f.add(measureLine(m));
  // measure2 AC-5: the human accepted the red measurements at gate:measure; the reason stays on the card.
  const last = run.gates.at(-1);
  if (last?.gate === "gate:measure" && last.decision === "accept") f.whole(`Accepted at gate:measure: ${last.comment ?? ""}`);
  const skips = skipped(ctx);
  if (skips.length > 0) f.add(`Skipped: ${skips.join("; ")}`);
  f.whole(...decisionFacts(ctx));
  return {
    gate: "accept",
    title: `Accept: ${run.mode === "task" ? (run.stage ?? "task") : "quick"} · ${taskCount(run)}`,
    facts: f.list,
    keep: f.keep,
    prompts: [{ text: "accept the result", default: null, answers: [{ ...A.approve, label: "accept" }, { ...A.reject, label: "reject (a comment follows; it becomes a fix task)" }, A.cancel] }],
    source: acceptSource(ctx.projectDir),
    hint: resumeHint(run.id),
  };
}

/** The kept card when it still holds (same HEAD), so a resume does not run the final check again (AC-68). */
async function acceptShown(ctx: Ctx): Promise<void> {
  const kept = ctx.run.card;
  const source = acceptSource(ctx.projectDir);
  if (kept !== null && kept.gate === "accept" && kept.source === source) {
    ctx.out(cardText(kept));
    return;
  }
  const changed = kept !== null && kept.gate === "accept";
  // measure2 AC-2: what gate:measure ran on this source is shown, not run again (acceptGate checked the source).
  const m = ctx.run.measures;
  showCard(ctx, acceptCard(ctx, m?.final ?? null, m?.results ?? []));
  if (changed && ctx.answering) throw new GateChanged(resumeHint(ctx.run.id));
}

/** measure2 AC-9: the measurements are missing (an old run file) or were taken on another source. */
function needsMeasure(ctx: Ctx): boolean {
  const m = ctx.run.measures;
  return m === undefined || m.source !== acceptSource(ctx.projectDir);
}

/** The fix task F<k> for a gate:accept reject (AC-22, AC-25). */
export function newFixTask(ctx: Ctx, comment: string, feedback = `The human rejected the result at gate:accept: ${comment}`): string {
  const k = ctx.run.tasks.filter((t) => /^F\d+$/.test(t.id)).length + 1;
  const task = newTask(`F${k}`);
  task.lastFeedback = feedback;
  ctx.run.tasks.push(task);
  return task.id;
}

/**
 * The comment of the record that made fix task `id`: F<k> is the k-th gate:accept reject or gate:measure fix, one
 * sequence in gates-list order (measure2 A2).
 */
export function fixComment(run: RunFile, id: string): string {
  const k = Number(id.slice(1));
  const rejects = run.gates.filter((g) => (g.gate === "gate:accept" && g.decision === "reject") || (g.gate === "gate:measure" && g.decision === "fix"));
  return rejects[k - 1]?.comment ?? "";
}

export const acceptGate: StepHandler = async (ctx) => {
  // AC-88: the result is accepted only on the approved spec.
  if (specChanged(ctx)) return toSpecApprove(ctx);
  // measure2 AC-9: gate:measure runs the final check and the measurements again before any answer.
  if (needsMeasure(ctx)) return { type: "remeasure", unseen: true };
  await acceptShown(ctx);
  for (;;) {
    const a = await ask(ctx, "accept> ");
    if (a === null) return NO_INPUT;
    const s = a.trim();
    if (s === "a" || s === "r" || s.startsWith("r ")) {
      if (specChanged(ctx)) return toSpecApprove(ctx);
      // AC-68: the human decides on what the card showed; a moved source measures again, then rebuilds the card.
      if (needsMeasure(ctx)) return { type: "remeasure", unseen: true };
      if (ctx.run.card?.source !== acceptSource(ctx.projectDir)) {
        await acceptShown(ctx);
        continue;
      }
    }
    if (s === "a") {
      recordGate(ctx, "gate:accept", "accept");
      return { type: "accept" };
    }
    if (s === "c") {
      recordGate(ctx, "gate:accept", "cancel");
      return { type: "cancel" };
    }
    if (s === "r" || s.startsWith("r ")) {
      const c = await comment(ctx, s);
      if (c === null) return NO_INPUT;
      recordGate(ctx, "gate:accept", "reject", c);
      return { type: "reject", task: newFixTask(ctx, c) };
    }
    invalid(ctx, "Answer a (accept), r (reject, then a comment) or c (cancel).");
  }
};

export { limitAnswers };

/** The gate:limit card (AC-31, AC-35, AC-38, AC-57, AC-64, AC-66, AC-68). */
function limitCard(ctx: Ctx): CardInput {
  const { run } = ctx;
  const back = run.returnTo;
  const task = back ? parseNext(back).task : null;
  const reason = run.limitReason ?? "attempts";
  const f = new Facts();
  if (back) f.add(`Stopped before ${back}.`);
  if (reason === "refused-command" && run.refused !== undefined) {
    // allow1 AC-10: the list as it is now; a check that fails here exits 1 with next kept (AC-5).
    const list = allowedList(ctx.projectDir);
    if (list.kind === "failed") throw new RunError(checkFailed(list.why, resumeHint(run.id)), 1);
    f.whole(...refusedFacts(run.refused, list.entries, listSource(ctx.projectDir)));
  }
  const t = run.tasks.find((x) => x.id === task);
  if (t) {
    f.add(`${t.id}: attempts ${t.attempts} of ${ctx.mode.maxAttempts}`);
    if (t.lastFeedback) f.whole(`Last feedback:\n${t.lastFeedback}`);
  }
  const scope = { mode: run.mode, task };
  if (t && defersOffered(reason, scope)) {
    // defer1 AC-7: the verify as it is now, kept whole, and each change the human made.
    f.whole(`${t.id} verify: ${ctx.mode.taskInfo(ctx, t.id).verify}`);
    for (const c of t.verifyChanges ?? []) f.whole(`verify replaced ${c.at}: ${c.from} → ${c.to}`);
  }
  f.whole(...decisionFacts(ctx));
  f.whole(`Usage: ${cost(run)}`);
  const p = limitPrompt(reason, ctx.cfg.routing, scope);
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
function keepAnswer(t: RunTask, answer: string): void {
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
    const s = a.trim();
    if (s === "c") {
      recordGate(ctx, "gate:limit", "cancel");
      return { type: "cancel" };
    }
    if (run.limitReason === "fuse") {
      const f = raise(run, s);
      if (typeof f === "string") {
        invalid(ctx, f);
        continue;
      }
      run.fuse = f;
      recordGate(ctx, "gate:limit", "raise", s.slice(1).trim());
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
    if (run.limitReason === "test-conflict" && (s === "r" || s.startsWith("r "))) {
      // AC-64: the answer goes to implement with the conflict; no attempt is counted, so the model stays.
      const c = await comment(ctx, s, "answer for the implementer> ");
      if (c === null) return NO_INPUT;
      const task = run.returnTo ? parseNext(run.returnTo).task : null;
      const t = run.tasks.find((x) => x.id === task);
      if (t) keepAnswer(t, c);
      recordGate(ctx, "gate:limit", "retry", c, { reason: "test-conflict" });
      return { type: "resume" };
    }
    if (run.limitReason === "refused-command") {
      if (s !== "r") {
        invalid(ctx, "Answer r (retry) or c (cancel).");
        continue;
      }
      // allow1 AC-11: gates.json and tasks.json are read again, so the human's hand fix counts; a file that cannot be
      // read exits 1 here with next kept. No attempt is counted; the loop removes `refused`.
      ctx.cfg = loadRunConfig(ctx.projectDir);
      requirePlanOnResume(ctx.projectDir, ctx.cfg, run);
      recordGate(ctx, "gate:limit", "retry", null, { reason: "refused-command" });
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
      recordGate(ctx, "gate:limit", "retry", c === "" ? null : c);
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
    invalid(ctx, invalidLimitText(run.limitReason, { mode: run.mode, task }));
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
  t.pendingChanges = [];
  keepAnswer(t, c);
  run.returnTo = taskNext("implement", t.id);
  recordGate(ctx, "gate:limit", "retry", c, { reason: "tests-changed" });
  return { type: "resume" };
}

/** The branches and commits a cancelled run keeps (AC-28). */
export function cancelledText(projectDir: string, run: RunFile): string {
  const commits = run.tasks.flatMap((t) => {
    if (t.commit === null || t.commit === "empty") return [];
    const subject = git(projectDir, ["log", "-1", "--format=%s", t.commit]).stdout.trim();
    return [`  ${short(t.commit)} ${subject}`];
  });
  return [
    `Run ${run.id} cancelled. Branches and commits are kept.`,
    `Branches: ${run.createdBranches.length > 0 ? run.createdBranches.join(", ") : "(none created)"}`,
    ...(commits.length > 0 ? ["Commits:", ...commits] : ["Commits: none"]),
  ].join("\n");
}

/** A task commit is a sha: not null, not "empty". The spec commit is not a task's, so it never counts (metrics2 D3). */
export function hasTaskCommit(t: RunFile["tasks"][number]): boolean {
  return t.commit !== null && t.commit !== "empty";
}

export function finishedText(run: RunFile): string {
  const n = run.tasks.filter(hasTaskCommit).length;
  const d = deferredIds(run);
  const left = d.length > 0 ? `; deferred: ${d.join(", ")}` : "";
  return `Run ${run.id} finished on ${run.branch} with ${n} commit(s)${left}. Nothing was pushed: push and merge are yours.`;
}
