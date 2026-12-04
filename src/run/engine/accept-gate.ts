/**
 * gate:accept and its card. Spec: AC-21, AC-22, AC-25, AC-46, AC-56, AC-61, AC-68, AC-88; measure2 AC-2, AC-5, AC-9.
 */
import { type CheckRun } from "../checks.js";
import { diffStat, dirtyPaths, git, headSha } from "../git.js";
import type { MeasureResult, Measures, RunFile } from "../types.js";
import { measureLine } from "./measure.js";
import { timeFacts } from "./timing.js";
import { A, cardText, decisionFacts, Facts, GateChanged, invalid, sha256, showCard, type CardInput } from "./card.js";
import { driverCheck, Interrupted, newTask, resumeHint, type Ctx, type StepHandler } from "./context.js";
import { timedOutError } from "./task-core.js";
import { specChanged, toSpecApprove } from "./spec-change.js";
import { allDeferredLines, deferredLine, finalScope, fixSkipLines, taskCount, testChangeLines } from "./accept-card.js";
import { ask, comment, costText, NO_INPUT, recordGate, short } from "./gate-common.js";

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
  f.whole(`Usage: ${costText(run)}`);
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
    f.whole(...testChangeLines(t));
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
  if (final === null) f.add(...allDeferredLines(run)).whole(...fixSkipLines(run));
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
