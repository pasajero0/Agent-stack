/** The gate:limit card's prompt text and answers; a new attempt names the retry route (effort1 AC-11, AC-20). */
import { parseRoute, type Routing } from "../routing.js";
import type { CardAnswer, RunFile } from "../types.js";
import { A } from "./card.js";

export function limitPrompt(reason: string, routing: Routing): { text: string; answers: CardAnswer[] } {
  const r = parseRoute(routing.retry);
  const attempt = r ? `a new attempt, ${r.model} · ${r.effort}` : "a new attempt";
  switch (reason) {
    case "fuse":
      return { text: "raise the fuse for this run (in its own unit, above what is used), or cancel", answers: [{ key: "f", follows: "number", label: "new limit" }, A.cancel] };
    case "decision":
      return { text: "answer the role's questions", answers: [{ key: "r", follows: "text", label: "retry with your answer (the role gets it)" }, A.cancel] };
    case "tests-changed":
      return {
        text: "allow these test changes, or send the task back",
        answers: [{ key: "a", follows: null, label: "allow exactly these (the checks run next)" }, { key: "r", follows: "text", label: `retry with a comment (${attempt})` }, A.cancel],
      };
    case "test-conflict":
      return {
        text: "fix the test or the spec by hand if needed, then answer the implementer",
        answers: [{ key: "r", follows: "text", label: "retry with your answer for the implementer (no attempt is counted)" }, A.cancel],
      };
    case "refused-command":
      return {
        text: "change the command or the allow list by hand, then retry; or cancel",
        answers: [{ key: "r", follows: null, label: "retry (gates.json and tasks.json are read again; no attempt is counted)" }, A.cancel],
      };
    case "attempts":
    case "blocked":
    case "review-loop":
      return {
        text: "retry (r may be followed by a comment for the implementer), say you fixed the task by hand, or cancel",
        answers: [
          { key: "r", follows: null, label: `retry (${attempt})` },
          { key: "v", follows: null, label: "I fixed it by hand (the checks run again; no attempt is counted)" },
          A.cancel,
        ],
      };
    default:
      return { text: "retry or cancel", answers: [{ key: "r", follows: null, label: `retry (${attempt})` }, A.cancel] };
  }
}

export const limitAnswers = (reason: string, routing: Routing): CardAnswer[] => limitPrompt(reason, routing).answers;

/**
 * allow1 AC-10: the facts of a `refused-command` stop: the refused command, why, the effective list with its source
 * (the setting in gates.json, or the default), and what the human does.
 */
export function refusedFacts(refused: NonNullable<RunFile["refused"]>, entries: string[], source: "setting" | "default"): string[] {
  const from = source === "setting" ? ".claude/gates.json → run.allowedCommands" : "default";
  return [
    `Refused: ${refused.what}: ${refused.cmd}`,
    `Why: ${refused.why}`,
    `Allowed (${from}): ${entries.length > 0 ? entries.join(" · ") : "(none)"}`,
    "To go on: change the command (tasks.json or commands.* in gates.json) or add an entry to run.allowedCommands, by hand; then retry.",
  ];
}
