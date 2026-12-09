/**
 * gate:cleanup-off (Q1): the driver does not run unattended with process cleanup off. At a start or a resume with
 * a reason, the run stops here before the first step; `g` goes on (recorded in `run.gates`), `c` cancels.
 * It is not a step of the table: it runs before the loop and `run.next` stays where it was.
 */
import { RunError } from "../../errors.js";
import { nonePrompter } from "../../gate.js";
import { releaseLock, writeRun } from "../../store.js";
import type { CardAnswer } from "../../types.js";
import { A, cardText, Facts, GateChanged, invalid, readAnswer, readLine, showCard } from "../card.js";
import { commandName } from "../command.js";
import { resumeHint, type Ctx } from "../context.js";
import { answerSourceOf, ask, recordGate } from "./common.js";
import { cancelledText } from "../end-texts.js";

export type CleanupOffOutcome = "go-on" | "cancel" | "wait";

export const GO_ON: CardAnswer ={ key: "g", word: "go-on", follows: null, label: "go on without cleanup" };
const KEYS = "go-on (g) | cancel (c)";

/**
 * F1: under `--answer` a run that waits at another gate keeps that gate's card. The first answer must be `g`
 * (go on without cleanup); the answers after it reach the gate the run waits at. Anything else is refused.
 */
async function goOnFirst(ctx: Ctx, reason: string): Promise<CleanupOffOutcome> {
  const { run } = ctx;
  const at = run.card === null ? run.next : `gate:${run.card.gate}`;
  const first = await ask(ctx, "cleanup-off> ");
  const firstLine = first === null ? null : readAnswer(first.trim(), [GO_ON]);
  if (firstLine === null || "refused" in firstLine || firstLine.line !== "g") {
    run.status = "waiting";
    writeRun(ctx.projectDir, run);
    throw new RunError(
      [
        `Run ${run.id} waits at ${at}, but process cleanup is off (${reason}), so the driver stops at gate:cleanup-off first.`,
        `Nothing was applied; the run keeps waiting at ${at}.`,
        `Answer g (go on without cleanup) first, then the answer for ${at}: ${resumeHint(run.id)} --answer g --answer <answer>`,
        `To make cleanup work instead, start the driver as the bare command, outside the sandbox: ${resumeHint(run.id)}`,
      ].join("\n"),
      1
    );
  }
  // Not recordGate: the answers left belong to the waiting gate, and its decisions stay for its card.
  run.gates.push({ gate: "gate:cleanup-off", at: new Date().toISOString(), decision: "go-on", comment: reason, ...answerSourceOf(ctx) });
  if ((ctx.prompter.left?.() ?? []).length === 0) {
    ctx.prompter = nonePrompter;
    ctx.answering = false;
  }
  writeRun(ctx.projectDir, run);
  return "go-on";
}

/** Stops at the gate; "wait" is exit 3, "cancel" ends the run, "go-on" lets the loop start. */
export async function cleanupOffGate(ctx: Ctx, reason: string): Promise<CleanupOffOutcome> {
  const { run } = ctx;
  if (ctx.answering && run.card?.gate !== "cleanup-off") return goOnFirst(ctx, reason);
  const f = new Facts();
  f.whole(
    `The driver cannot read the process list (${reason}), so it cannot find processes this run leaves behind.`,
    `To make cleanup work, cancel and start the driver again as the bare command, outside the sandbox: ${commandName()} run ...`,
    "Do not join it with other commands by &&, ; or a pipe: a joined command runs inside the sandbox."
  );
  const input = {
    gate: "cleanup-off" as const,
    title: "Cleanup is off",
    facts: f.list,
    keep: f.keep,
    prompts: [{ text: "go on without cleanup", default: null, answers: [GO_ON, A.cancel] }],
    hint: resumeHint(run.id),
  };
  try {
    if (run.card?.gate === "cleanup-off") ctx.out(cardText(run.card));
    else showCard(ctx, input);
    for (;;) {
      const a = await ask(ctx, "cleanup-off> ");
      if (a === null) {
        run.status = "waiting";
        writeRun(ctx.projectDir, run);
        ctx.out(`Waiting at gate:cleanup-off for your answer (${KEYS}): ${resumeHint(run.id)} --answer <answer>`);
        return "wait";
      }
      const s = readLine(ctx, a.trim());
      if (s === null) continue;
      if (s === "g") {
        // The decisions belong to the gate the run waited at before; its card shows them again.
        const decisions = run.humanDecisions;
        recordGate(ctx, "gate:cleanup-off", "go-on", reason);
        run.humanDecisions = decisions;
        run.card = null;
        break;
      }
      if (s === "c") {
        recordGate(ctx, "gate:cleanup-off", "cancel");
        run.card = null;
        run.status = "cancelled";
        writeRun(ctx.projectDir, run);
        releaseLock(ctx.projectDir);
        ctx.out(cancelledText(ctx.projectDir, run));
        return "cancel";
      }
      invalid(ctx, "Answer g (go on without cleanup) or c (cancel).");
    }
  } catch (e) {
    // A refused or changed gate keeps waiting, with its card kept (AC-70).
    if (e instanceof RunError || e instanceof GateChanged) {
      run.status = "waiting";
      writeRun(ctx.projectDir, run);
    }
    throw e;
  }
  // The answers reach only this gate; the next one waits for the human again.
  if (ctx.answering) {
    ctx.prompter = nonePrompter;
    ctx.answering = false;
  }
  writeRun(ctx.projectDir, run);
  return "go-on";
}
