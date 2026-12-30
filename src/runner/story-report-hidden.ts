/** The hidden lines of the story report (hidden1 AC-5, AC-6): from the step lines of an end run, the lines of its step `hidden`; pure. */
import { textsOf } from "../shared/is-texts.js";
import { HIDDEN } from "../switchboard/words.js";

const isHidden = (line: string): boolean => line.startsWith("hidden");

/** The step line that ran the built-in run `hidden`: one of its commands has that name. */
function runsHidden(step: Record<string, unknown>): boolean {
  const commands = step["commands"];
  return Array.isArray(commands) && commands.some((c) => typeof c === "object" && c !== null && (c as Record<string, unknown>)["name"] === HIDDEN);
}

/** The lines that start with `hidden` of the step `hidden`: its `reason` lines (red, did not start), then its `warnings` (count line, set aside, not checked, green before). Empty when no step ran it. */
export function hiddenLinesOf(steps: Record<string, unknown>[]): string[] {
  const step = steps.filter(runsHidden).at(-1);
  if (step === undefined) return [];
  const reason = typeof step["reason"] === "string" ? step["reason"].split(/\r?\n/) : [];
  return [...new Set([...reason, ...textsOf(step["warnings"])].filter(isHidden))];
}
