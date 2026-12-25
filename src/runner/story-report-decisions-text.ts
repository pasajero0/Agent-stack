/** The parts "Decisions" and "Questions and review notes" of the story report as Markdown lines: pure, from the facts of `story-decisions.ts`. */
import { span } from "./story-report-span.js";
import type { Decision, Note, Said } from "./story-report-types.js";

const spans = (texts: string[]): string => texts.map(span).join(", ");

/** What a comment is called, by its author. */
const answered = (by: Said["by"]): string => (by === "operator" ? "operator answered" : by === "human" ? "answered from outside Claude Code" : "unknown author answered");

/** The line of one answer; an accepted norm has its entries of `norms.json` under it. */
function saidLines(s: Said): string[] {
  const norm = [`  - ${s.by} accepted a broken norm: ${span(s.text)}`, ...s.entries.map((e) => `    - entry of norms.json: ${span(e.text)}, by ${e.by}`)];
  const lines = {
    comment: [`  - ${answered(s.by)}: ${span(s.text)}`],
    allow: [`  - ${s.by} allowed old tests: ${spans(s.paths)}`],
    norm,
    money: [`  - ${s.by} added money: ${s.text}`],
    rules: [`  - ${s.by} changed rule files: ${spans(s.paths)}`],
    unreadable: [`  - ${s.by} answered, and the decision cannot be read`],
  };
  return lines[s.kind];
}

function headLine(d: Decision): string {
  const { head } = d;
  const who = `${d.run} (${d.label})`;
  if (head.kind === "accepted") return `- ${who}, accepted: ${head.by}`;
  if (head.kind === "orphan") return `- ${who}, ${head.word}`;
  return `- ${who}, stop ${span(head.name)}: ${span(head.reason)}${head.end === null ? "" : `; ${head.end}`}`;
}

/** The part "Decisions", in the order of time. */
export function decisionLines(decisions: Decision[]): string[] {
  const lines = decisions.flatMap((d) => [headLine(d), ...d.said.flatMap(saidLines)]);
  return ["## Decisions", "", ...(lines.length === 0 ? ["- none"] : lines)];
}

/** The part "Questions and review notes". */
export function noteLines(notes: Note[]): string[] {
  return ["## Questions and review notes", "", ...(notes.length === 0 ? ["- none"] : notes.map((n) => `- ${n.kind}, ${n.run}: ${span(n.text)}`))];
}
