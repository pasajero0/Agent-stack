/** The hidden lines of the story report (hidden1 AC-5, AC-6): from the step lines of an end run, the lines of its step `hidden`; pure. */
import { textsOf } from "../shared/is-texts.js";
import { HIDDEN } from "../switchboard/words.js";
import { isRecord } from "../utils/is-record.js";

const isHidden = (line: string): boolean => line.startsWith("hidden");

const isCount = (line: string): boolean => line.startsWith("hidden: ");

/** The step line that ran the built-in run `hidden`: one of its commands has that name. */
function ranHidden(step: Record<string, unknown>): boolean {
  const commands = step["commands"];
  return Array.isArray(commands) && commands.some((c) => isRecord(c) && c["name"] === HIDDEN);
}

/** The lines that start with `hidden` of the step `hidden`: the count line first, then its `reason` lines (red, did not start), then its other `warnings` (set aside, not checked, green before). Empty when no step ran it. */
export function hiddenLinesOf(steps: Record<string, unknown>[]): string[] {
  const step = steps.filter(ranHidden).at(-1);
  if (step === undefined) return [];
  const reason = typeof step["reason"] === "string" ? step["reason"].split(/\r?\n/) : [];
  const lines = [...new Set([...reason, ...textsOf(step["warnings"])].filter(isHidden))];
  return [...lines.filter(isCount), ...lines.filter((l) => !isCount(l))];
}
