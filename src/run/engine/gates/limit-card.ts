/**
 * The gate:limit card's prompt text and answers; a new attempt names the retry route (effort1 AC-11, AC-20), except
 * after tests-changed, where it keeps the route of the attempt before (Q1).
 */
import { parseRoute, type Routing } from "../../routing.js";
import { isReservedId } from "../../task-ids.js";
import type { CardAnswer, Mode, RunFile } from "../../types.js";
import { A } from "../card.js";
import { PLAN_FILE } from "../plan-file.js";

/** The stops where `d` (defer) and `e` (new verify) are offered (defer1 AC-7). */
const DEFER_REASONS: readonly string[] = ["attempts", "blocked", "review-loop"];

/** What decides `d` and `e`: the run's mode and the stopped task's id (defer1 AC-7). */
export interface LimitScope {
  mode: Mode;
  task: string | null;
  /** Q1: the card of a test-conflict lists changed test titles, so `a <reason>` is offered. */
  titles?: boolean;
  /** The name of the stage's plan file, for the refused-command retry label (ADR 0015). */
  plan?: string;
}

/** A sub-task: story mode, and not an id of the driver (task-1 or a fix). */
export function isSubtask(scope: LimitScope | undefined): boolean {
  return scope !== undefined && scope.mode === "story" && scope.task !== null && !isReservedId(scope.task);
}

/** True when the card lists `d` and `e` (defer1 AC-7). */
export const defersOffered = (reason: string, scope?: LimitScope): boolean => DEFER_REASONS.includes(reason) && isSubtask(scope);

export function limitPrompt(reason: string, routing: Routing, scope?: LimitScope): { text: string; answers: CardAnswer[] } {
  const r = parseRoute(routing.retry);
  const attempt = r ? `a new attempt, ${r.model} · ${r.effort}` : "a new attempt";
  switch (reason) {
    case "fuse":
      return { text: "raise the fuse for this run (in its own unit, above what is used), or cancel", answers: [{ key: "f", word: "limit", follows: "number", label: "new limit" }, A.cancel] };
    case "decision":
      return { text: "answer the role's questions", answers: [{ key: "r", word: "retry", follows: "text", label: "retry with your answer (the role gets it)" }, A.cancel] };
    case "tests-changed":
      return {
        text: "allow these test changes, or send the task back",
        // Q1: a changed test is not the model's weakness, so this attempt keeps the route of the attempt before.
        answers: [{ key: "a", word: "allow", follows: null, label: "allow exactly these (the checks run next)" }, { key: "r", word: "retry", follows: "text", label: "retry with a comment (a new attempt on the same route)" }, A.cancel],
      };
    case "test-conflict":
      return {
        text: "fix the test or the spec by hand if needed, then answer the implementer",
        answers: [
          ...(scope?.titles === true ? [{ key: "a", word: "allow", follows: "text" as const, label: "allow exactly the test titles listed above, with a reason (the checks run next; no attempt is counted)" }] : []),
          { key: "r", word: "retry", follows: "text", label: "retry with your answer for the implementer (no attempt is counted)" },
          A.cancel,
        ],
      };
    case "refused-command":
      return {
        text: "change the command or the allow list by hand, then retry; or cancel",
        answers: [{ key: "r", word: "retry", follows: null, label: `retry (gates.json and ${scope?.plan ?? PLAN_FILE} are read again; no attempt is counted)` }, A.cancel],
      };
    case "network":
      return {
        text: "check the network or proxy, then retry; or cancel",
        answers: [{ key: "r", word: "retry", follows: null, label: "retry (the same call again; no attempt is counted)" }, A.cancel],
      };
    case "load":
      return {
        text: "stop what else loads the machine, then retry; or cancel",
        answers: [{ key: "r", word: "retry", follows: null, label: "retry (the load is read again; no attempt is counted)" }, A.cancel],
      };
    case "attempts":
    case "blocked":
    case "review-loop":
      return {
        text: "retry (r may be followed by a comment for the implementer), say you fixed the task by hand, or cancel",
        answers: [
          { key: "r", word: "retry", follows: null, label: `retry (${attempt})` },
          { key: "v", word: "fixed", follows: null, label: "I fixed it by hand (the checks run again; no attempt is counted)" },
          ...(defersOffered(reason, scope)
            ? [
                { key: "d", word: "defer", follows: "text" as const, label: "defer this task (its work is saved as a patch and reset; the next task starts)" },
                { key: "e", word: "edit", follows: "text" as const, label: "replace this task's verify (the checks run again; no attempt is counted)" },
              ]
            : []),
          A.cancel,
        ],
      };
    default:
      return { text: "retry or cancel", answers: [{ key: "r", word: "retry", follows: null, label: `retry (${attempt})` }, A.cancel] };
  }
}

export const limitAnswers = (reason: string, routing: Routing, scope?: LimitScope): CardAnswer[] => limitPrompt(reason, routing, scope).answers;

/** The text for an answer the gate:limit card does not list (Q1, defer1 AC-8). */
export function invalidLimitText(reason: string | null, scope?: LimitScope): string {
  if (reason === "test-conflict" && scope?.titles === true) return "Answer a and a reason, r and your answer, or c (cancel).";
  if (reason === "decision" || reason === "test-conflict") return "Answer r and your answer, or c (cancel).";
  if (reason !== null && defersOffered(reason, scope)) return "Answer r (retry, text may follow), v (fixed by hand), d <reason> (defer), e <command> (new verify) or c (cancel).";
  return "Answer r (retry, text may follow), v (fixed by hand) or c (cancel).";
}

/**
 * allow1 AC-10: the facts of a `refused-command` stop: the refused command, why, the effective list with its source
 * (the setting in gates.json, or the default), and what the human does.
 */
export function refusedFacts(refused: NonNullable<RunFile["refused"]>, entries: string[], source: "setting" | "default", plan: string): string[] {
  const from = source === "setting" ? ".claude/gates.json → run.allowedCommands" : "default";
  return [
    `Refused: ${refused.what}: ${refused.cmd}`,
    `Why: ${refused.why}`,
    `Allowed (${from}): ${entries.length > 0 ? entries.join(" · ") : "(none)"}`,
    `To go on: change the command (${plan} or commands.* in gates.json) or add an entry to run.allowedCommands, by hand; then retry.`,
  ];
}
