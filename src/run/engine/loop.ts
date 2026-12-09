/**
 * The engine loop: the handler for `next` returns an event, the table gives the new `next`, the run file is
 * written, repeat. Ends at a gate without input (3), finished or cancelled (0), or a `RunError` (its code).
 */
import { RunError } from "../errors.js";
import { nonePrompter } from "../gate.js";
import { readSpecFlow } from "../config.js";
import { requireSameFlow } from "../spec-flow.js";
import { releaseLock, writeRun } from "../store.js";
import type { RunFile } from "../types.js";
import { answerName, GateChanged } from "./card.js";
import { closeStep, openStep } from "./timing.js";
import { cancelHint, Interrupted, resumeHint, type Ctx, type StepHandler } from "./context.js";
import { CommandRefused } from "./driver-check.js";
import { acceptGate } from "./gates/accept.js";
import { limitGate } from "./gates/limit.js";
import { cancelledText, finishedText } from "./end-texts.js";
import { DeferFailed } from "./defer.js";
import { measureGate } from "./gates/measure.js";
import { guardLoad } from "./load-guard.js";
import { commonHandlers } from "./steps-common.js";
import { toLimit } from "./task-core.js";
import { parseNext, transition, type StepEvent, type StepKind } from "./transitions.js";

export type ExitCode = 0 | 1 | 3;

/**
 * The line after a card when no answer came (AC-29, AC-68): the command and the keys the gate takes, so it does
 * not read as an error. A gate with no answers (spec-merge) gives the plain resume command.
 */
function waitingLine(run: RunFile): string {
  const answers = run.card?.prompts[0]?.answers ?? [];
  const keys = answers.map((a) => `${answerName(a)}${a.follows === null ? "" : ` <${a.follows}>`}`).join(" | ");
  // AC-16 (grill1): a minor prompt that starts the input lists its keys, as a lone first prompt does.
  const minorFirst = answers.some((a) => /^m[1-9][0-9]*$/.test(a.key));
  return keys === "" || ((run.card?.prompts.length ?? 0) > 1 && !minorFirst)
    ? `Waiting at ${run.next}. Go on with: ${resumeHint(run.id)}`
    : `Waiting at ${run.next} for your answer (${keys}): ${resumeHint(run.id)} --answer <answer>`;
}

/** Puts the run back as it was before the gate: under `--answer` a refused gate applies nothing (AC-70). */
function restore(run: RunFile, snap: RunFile): void {
  for (const k of Object.keys(run)) delete (run as unknown as Record<string, unknown>)[k];
  Object.assign(run, snap);
}

export async function runLoop(ctx: Ctx): Promise<ExitCode> {
  const handlers: Partial<Record<StepKind, StepHandler>> = {
    ...commonHandlers,
    "gate:measure": measureGate,
    "gate:accept": acceptGate,
    "gate:limit": limitGate,
    ...ctx.mode.handlers,
  };
  const { run } = ctx;
  try {
    for (;;) {
      if (ctx.signal.aborted) throw new Interrupted();
      // AC-84: a gates.json edit while the run is open stops it before the next step.
      requireSameFlow(run, readSpecFlow(ctx.projectDir));
      const { kind, task } = parseNext(run.next);
      // AC-79: the step in progress, for now.json and the status line; AC-81: its time.
      ctx.progress.step(run.next);
      openStep(run, run.next);
      const handler = handlers[kind];
      if (!handler) throw new RunError(`Step ${kind} is not built for ${run.mode} mode.`, 1);
      const gate = kind.startsWith("gate:");
      // AC-70: the gate that reads `--answer` either decides with all of them, or applies nothing.
      const snap = gate && ctx.answering ? structuredClone(run) : null;
      let event: StepEvent;
      try {
        // Q1 load guard: the sensor, the light and the load pause run before the step; a held load stops at gate:limit.
        event = (gate ? null : await guardLoad(ctx, kind)) ?? (await handler(ctx, task));
      } catch (e) {
        // allow1 AC-10: a refused check command stops at gate:limit, back to this step; nothing of it runs again.
        if (!(e instanceof CommandRefused)) {
          // defer1 AC-14: a deferral recorded before a failed patch write or reset is kept, so --resume finishes it.
          // Q1: an error that is not a RunError (a git failure, say) puts the run back too, so the next --resume answer is accepted.
          if (snap !== null && !(e instanceof Interrupted) && !(e instanceof DeferFailed)) {
            // A changed gate keeps its new card, so --status shows what to read again (AC-68).
            const card = e instanceof GateChanged ? run.card : snap.card;
            // measure2 AC-9: the measurements of the new source stay with the new card, so a resume runs nothing again.
            const measures = e instanceof GateChanged ? run.measures : snap.measures;
            // Q1: the steps too, so the `measure` work entry of the new source is not lost.
            const steps = e instanceof GateChanged ? run.steps : snap.steps;
            restore(run, snap);
            run.card = card;
            run.steps = steps;
            if (measures !== undefined) run.measures = measures;
            run.status = "waiting";
          }
          throw e;
        }
        run.refused = { what: e.what, cmd: e.cmd, why: e.why };
        event = toLimit(ctx, "refused-command", run.next);
      }
      if (event.type === "no-input") {
        run.status = "waiting";
        if (snap !== null) {
          // AC-70: the answers ran out before the gate decided; nothing of it is applied.
          restore(run, snap);
          run.status = "waiting";
          writeRun(ctx.projectDir, run);
          ctx.out(`Waiting at ${run.next}: the answers ran out before the gate decided, so nothing was applied. Give every answer it takes: ${resumeHint(run.id)} --answer …`);
          return 3;
        }
        writeRun(ctx.projectDir, run);
        ctx.out(waitingLine(run));
        return 3;
      }
      // measure2 AC-9: the answers stay for the next gate, which shows its new card and refuses them (v04 AC-68).
      if (snap !== null && event.unseen !== true) {
        // AC-88: a gate that found a changed spec read none of its answers; say so, they are not applied.
        const unused = event.type === "spec-changed" ? (ctx.prompter.left?.() ?? []) : [];
        if (unused.length > 0) ctx.out(`Not used: ${unused.map((a) => JSON.stringify(a)).join(", ")} — the spec changed, so ${run.next} decided nothing. Read the new card.`);
        // The answers reach only this gate; the next one waits for the human again.
        ctx.prompter = nonePrompter;
        ctx.answering = false;
      }
      if (gate) run.card = null;
      closeStep(run);
      const t = transition(run.next, event, run.returnTo);
      // replan1 AC-2: after p the run goes to plan with returnTo null; the marker keeps where it came from.
      // replan1 AC-6: the approved replan goes on at its first new sub-task, so nothing returns anywhere.
      if (kind === "gate:limit" || event.type === "reapproved" || event.type === "replan" || event.type === "replanned") {
        run.returnTo = null;
        run.limitReason = null;
      }
      // allow1 AC-11: a retry or a cancel at gate:limit removes the refused command.
      if (kind === "gate:limit") {
        delete run.refused;
        delete run.loadStop;
      }
      run.next = t.next;
      run.status = t.status;
      writeRun(ctx.projectDir, run);
      if (t.status === "finished" || t.status === "cancelled") {
        releaseLock(ctx.projectDir);
        try {
          await ctx.atEnd?.(ctx.projectDir, run.id, ctx.out);
        } catch (e) {
          // Q1: the end step never changes how the run ends.
          ctx.out(`End step failed: ${e instanceof Error ? e.message : String(e)}`);
        }
        ctx.out(t.status === "finished" ? finishedText(run) : cancelledText(ctx.projectDir, run));
        return 0;
      }
    }
  } catch (e) {
    // A gate refused under --answer keeps waiting, so its entry stays open (AC-70, AC-81).
    if (run.status !== "waiting") closeStep(run);
    writeRun(ctx.projectDir, run);
    if (e instanceof Interrupted) {
      // AC-74: the lock stays with the run, so a new run is refused until this one goes on or is cancelled.
      ctx.out(`Interrupted at ${run.next}. The run is kept and holds the lock: no other run starts in this repo until it goes on or is cancelled.`);
      ctx.out(`  continue: ${resumeHint(run.id)}`);
      ctx.out(`  cancel:   ${cancelHint(run.id)}`);
      return 1;
    }
    if (e instanceof RunError) {
      ctx.out(e.message);
      return e.exitCode;
    }
    throw e;
  }
}
