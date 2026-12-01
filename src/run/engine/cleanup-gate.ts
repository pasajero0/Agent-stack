/**
 * gate:cleanup-off (Q1): the driver does not run unattended with process cleanup off. At a start or a resume with
 * a reason, the run stops here before the first step; `g` goes on (recorded in `run.gates`), `c` cancels.
 * It is not a step of the table: it runs before the loop and `run.next` stays where it was.
 */
import { RunError } from "../errors.js";
import { nonePrompter } from "../gate.js";
import { releaseLock, writeRun } from "../store.js";
import { A, cardText, Facts, GateChanged, invalid, showCard } from "./card.js";
import { commandName } from "./command.js";
import { resumeHint, type Ctx } from "./context.js";
import { ask, cancelledText, recordGate } from "./gates.js";

export type CleanupOffOutcome = "go-on" | "cancel" | "wait";

const KEYS = "g (go on without cleanup) | c (cancel)";

/** Stops at the gate; "wait" is exit 3, "cancel" ends the run, "go-on" lets the loop start. */
export async function cleanupOffGate(ctx: Ctx, reason: string): Promise<CleanupOffOutcome> {
  const { run } = ctx;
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
    prompts: [{ text: "go on without cleanup", default: null, answers: [{ key: "g", follows: null, label: "go on without cleanup" }, A.cancel] }],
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
      const s = a.trim();
      if (s === "g") {
        recordGate(ctx, "gate:cleanup-off", "go-on", reason);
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
