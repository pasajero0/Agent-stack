/**
 * What every gate uses: the prompter wait, the gate record, the comment after `r`, the human's feedback and the
 * cost line. Spec: "Gate input", AC-21, AC-32, AC-57, AC-62, AC-70. Task-mode gates reuse `ask` and `recordGate`.
 */
import { RunError } from "../../core/rules/errors.js";
import { fixNumber } from "../../core/rules/task-ids.js";
import type { AnswerSource, GateRecord, RunFile } from "../../core/types/types.js";
import { fuseText } from "../../core/rules/fuse-text.js";
import { Interrupted, type Ctx } from "../../adapters/run/context.js";
import type { StepEvent } from "../../core/rules/transitions.js";

export const short = (sha: string): string => sha.slice(0, 7);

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

/**
 * The comment of the record that made fix task `id`: fix-<k> is the k-th gate:accept reject or gate:measure fix, one
 * sequence in gates-list order (measure2 A2).
 */
export function fixComment(run: RunFile, id: string): string {
  const k = fixNumber(id);
  const rejects = run.gates.filter((g) => (g.gate === "gate:accept" && g.decision === "reject") || (g.gate === "gate:measure" && g.decision === "fix"));
  return rejects[k - 1]?.comment ?? "";
}

/** The run's cost line (AC-21, AC-23, AC-62): unknown-cost calls are named, and a dollar fuse is flagged. */
export function costText(run: RunFile): string {
  const unknown = run.costUnknownCalls > 0 ? `, ${run.costUnknownCalls} with unknown cost` : "";
  const usd = run.fuse !== "off" && "usd" in run.fuse;
  const warn = unknown !== "" && usd ? "; the dollar fuse may count too little" : "";
  return `cost $${run.costUsd.toFixed(4)} over ${run.calls} calls${unknown} (fuse ${fuseText(run.fuse)}${warn})`;
}
