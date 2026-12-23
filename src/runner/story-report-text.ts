/** The story report as Markdown text: pure, from the record of facts (`story-report-types.ts`). A text of a role or of a plan is a quote in one code span. */
import type { OtherRun, StoryFacts, TaskFact, Warned } from "./story-report-types.js";

/** A quote: one code span on one line. Each line break and control character is a space; the fence has one more backtick than the longest row in the text. Nothing is cut. */
function span(text: string): string {
  const flat = text.replace(/\p{Cc}/gu, " ");
  const longest = Math.max(0, ...(flat.match(/`+/g) ?? []).map((m) => m.length));
  const fence = "`".repeat(longest + 1);
  const pad = /^[` ]|[` ]$/.test(flat) || flat === "" ? " " : "";
  return `${fence}${pad}${flat}${pad}${fence}`;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const worked = (w: { minutes: string; cost: string }): string => `${w.minutes}, ${w.cost}`;

function head(f: StoryFacts): string[] {
  const hand = f.byHand === 0 ? "" : `, ${f.byHand} of them by hand`;
  const forgotten = f.story.forgotten === 0 ? "" : `, ${f.story.forgotten} of them forgotten by --from`;
  const spec = f.spec === null ? "spec run: not known" : `spec run ${f.spec.id}: ${worked(f.spec)}`;
  return [
    `# Report of the story ${f.planId}`,
    "",
    `- result: ${f.result}`,
    `- branch: ${f.branch.replace(/\p{Cc}/gu, " ")}; the runner did not push it`,
    `- tasks: ${f.done} of ${f.tasks.length} done${hand}`,
    `- story: ${worked(f.story)}, ${plural(f.story.runs, "run", "runs")}${forgotten}`,
    `- plan run ${f.planId}: ${worked(f.plan)}; ${spec}`,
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
    ...f.problems.map((p) => `- ${p.replace(/\p{Cc}/gu, " ")}`),
    ...f.warned.map(warnLine),
  ];
  return ["## Warnings and what is not proven", "", ...(lines.length === 0 ? ["- none"] : lines)];
}

function undo(f: StoryFacts): string[] {
  const u = f.undo;
  const whole = u.noCommand === null ? (u.commits.length === 0 ? "the story made no commit" : `the whole story: \`git revert --no-edit ${u.began.slice(0, 7)}..HEAD\``) : `no command for the whole story: ${u.noCommand.replace(/\p{Cc}/gu, " ")}`;
  return ["## To undo", "", `- ${whole}`, ...u.commits.map((c) => `- ${c.sha.slice(0, 7)} ${span(c.subject)}: ${c.label}`), `- before the story: plan run ${u.planCommit}; spec run ${u.specCommit}`];
}

/** The head and the parts; the part "Decisions" and the part "Questions and review notes" of Task 5 stand between "Done" and "Warnings". */
export function reportText(f: StoryFacts): string {
  const parts = [head(f), done(f), warnings(f), undo(f)];
  return `${parts.map((p) => p.join("\n")).join("\n\n")}\n`;
}
