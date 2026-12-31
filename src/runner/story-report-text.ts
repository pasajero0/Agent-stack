/** The story report as Markdown text: pure, from the record of facts (`story-report-types.ts`). A text of a role or of a plan is a quote in one code span. */
import { oneLine } from "../utils/one-line.js";
import { decisionLines, noteLines } from "./story-report-decisions-text.js";
import { runsByKey } from "./runs-by-key.js";
import { span } from "./story-report-span.js";
import type { OtherRun, StoryFacts, TaskFact, Warned } from "./story-report-types.js";

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const worked = (w: { minutes: string; cost: string }): string => `${w.minutes}, ${w.cost}`;

/** The line `open` of the head: the questions and the stops that wait for an answer. */
function openText(o: StoryFacts["open"]): string {
  const parts: string[] = [];
  if (o.questions > 0) parts.push(plural(o.questions, "question", "questions"));
  if (o.stops > 0) parts.push(plural(o.stops, "stop", "stops"));
  return parts.length === 0 ? "none" : parts.join(", ");
}

function head(f: StoryFacts): string[] {
  const hand = f.byHand === 0 ? "" : `, ${f.byHand} of them by hand`;
  const forgotten = f.story.forgotten === 0 ? "" : `, ${f.story.forgotten} of them forgotten by --from`;
  const spec = f.spec === null ? "spec run: not known" : `spec run ${f.spec.id}: ${worked(f.spec)}`;
  return [
    `# Report of the story ${f.planId}`,
    "",
    `- result: ${oneLine(f.result)}`,
    `- branch: ${oneLine(f.branch)}; the runner did not push it`,
    `- tasks: ${f.done} of ${f.tasks.length} done${hand}`,
    `- story: ${worked(f.story)}, ${plural(f.story.runs, "run", "runs")}${forgotten}`,
    `- plan run ${f.planId}: ${worked(f.plan)}; ${spec}`,
    `- open: ${openText(f.open)}`,
  ];
}

function taskLine(t: TaskFact): string {
  const numbers = t.minutes === undefined || t.cost === undefined ? [] : [worked({ minutes: t.minutes, cost: t.cost })];
  const parts = [t.word, `criteria ${t.criteria}`, ...(t.commits.length === 0 ? [] : [`commits ${t.commits.map((c) => c.slice(0, 7)).join(", ")}`]), ...numbers, ...(t.runs.length === 0 ? [] : [`runs ${t.runs.join(", ")}`])];
  return `- task ${t.n}, ${span(t.title)}: ${parts.join("; ")}`;
}

const otherLine = (o: OtherRun): string => `- ${o.kind === "end" ? "end run" : "fix run"} ${o.id}: ${o.word}; ${worked(o)}`;

const done = (f: StoryFacts): string[] => ["## Done, point by point", "", ...f.tasks.map(taskLine), ...f.others.map(otherLine)];

const warnLine = (w: Warned): string => `- warning, ${w.runs.join(", ")}: ${span(w.text)}`;

function warnings(f: StoryFacts): string[] {
  const end = f.endNotRun;
  const lines = [
    ...(f.notRunAtEnd.length === 0 ? [] : [`- no step of the end workflow runs: ${f.notRunAtEnd.join(", ")}; CI decides`]),
    ...(end.names.length === 0 ? [] : [`- ${end.ran ? "the last end run did not run" : "no end run ran"}: ${end.names.join(", ")}`]),
    ...(f.noGuarantee.length === 0 ? [] : [`- ${f.noGuarantee.join(", ")} had no guarantees`]),
    ...f.handTasks.map((n) => `- task ${n} was done by hand: no run checked it`),
    ...f.problems.map((p) => `- ${oneLine(p)}`),
    ...f.warned.map(warnLine),
  ];
  return ["## Warnings and what is not proven", "", ...(lines.length === 0 ? ["- none"] : lines)];
}

/** The section of the hidden checks of the last end run; no lines, no section. */
const hidden = (f: StoryFacts): string[] => (f.hidden.length === 0 ? [] : ["## Hidden checks", "", ...f.hidden.map((l) => `- ${span(l)}`)]);

/** The section `## Real run` of the last end run: the text of its evidence file, then the line `File:`. No file, no section. */
const real = (f: StoryFacts): string[] => (f.evidence === null ? [] : [f.evidence.text.replace(/\n+$/, ""), "", `File: ${f.evidence.path}`]);

function undo(f: StoryFacts): string[] {
  const u = f.undo;
  const whole = u.noCommand === null ? (u.commits.length === 0 ? "the story made no commit" : `the whole story: \`git revert --no-edit ${u.began.slice(0, 7)}..${u.head.slice(0, 7)}\``) : `no command for the whole story: ${oneLine(u.noCommand)}`;
  return ["## To undo", "", `- ${whole}`, ...u.commits.map((c) => `- ${c.sha.slice(0, 7)} ${span(c.subject)}: ${c.label}`), `- before the story: plan run ${u.planCommit}; spec run ${u.specCommit}`];
}

/** The notes that stay as known limits: a review note, a question accepted with the run. One line for a kind and a text, with each run id once. */
function limits(f: StoryFacts): string[] {
  const kept = f.notes.filter((n) => n.kind === "review note" || n.kind === "question accepted with the run");
  const lines = runsByKey(kept, (n) => JSON.stringify([n.kind, n.text]), (n) => n.run).map((g) => `- ${g.item.kind}, ${g.runs.join(", ")}: ${span(g.item.text)}`);
  return ["## Known limits", "", ...(lines.length === 0 ? ["- none"] : lines)];
}

/** The head and the six parts, in the order of the Contract. */
export function reportText(f: StoryFacts): string {
  const parts = [head(f), done(f), decisionLines(f.decisions), noteLines(f.notes), warnings(f), hidden(f), real(f), undo(f), limits(f)].filter((p) => p.length > 0);
  return `${parts.map((p) => p.join("\n")).join("\n\n")}\n`;
}
