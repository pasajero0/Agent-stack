/**
 * The story report (onloop1 AC-6, AC-13): from the plan, the story state and the views of the runs it makes one record of facts, then the
 * text, then the file `story-<plan-run-id>.report.md`. The facts come from the journals, git and the state; nothing here calls a model,
 * and nothing thrown leaves `reportLine`: what cannot be read becomes a line of the report, or the warning that it was not written.
 */
import { existsSync } from "node:fs";
import { join, posix } from "node:path";
import { markPath } from "../guards/acceptance-mark.js";
import { isRunId } from "../shared/run-id.js";
import { isRecord } from "../utils/is-record.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
import { oneLine } from "../utils/one-line.js";
import { writeAtomic } from "../utils/write-atomic.js";
import { decisionFacts, type ScanRun } from "./story-decisions.js";
import { notRun, notRunOf } from "./story-done.js";
import type { RunView, StoryRun } from "./story-next.js";
import type { StoryPlan, StoryTask } from "./story-plan.js";
import { viewsOf } from "./story-views.js";
import type { StoryState } from "./story-state.js";
import { storyCommits, type Made } from "./story-report-git.js";
import { runsByKey } from "./runs-by-key.js";
import { runFact,type RunFact } from "./story-run-facts.js";
import { evidenceOf } from "./story-report-evidence.js";
import { hiddenLinesOf } from "./story-report-hidden.js";
import { reportText } from "./story-report-text.js";
import type { OtherRun, StoryFacts, TaskFact, Warned, Worked } from "./story-report-types.js";

/** What one report needs. `result` is `story done`, or `stopped: ` and the first line of the stop. */
export interface ReportInput {
  dir: string;
  plan: StoryPlan;
  st: StoryState;
  views: Record<string, RunView>;
  result: string;
}

/** The facts of the runs, by id, and the views of all of them. */
interface Known {
  input: ReportInput;
  facts: Map<string, RunFact>;
  views: Record<string, RunView>;
  forgotten: StoryRun[];
}

const NOT_KNOWN = "not known";

const sum = (values: (number | null)[]): number | null => (values.length === 0 || values.some((v) => v === null) ? null : values.reduce<number>((a, v) => a + (v ?? 0), 0));

const minutesText = (s: number | null): string => (s === null ? NOT_KNOWN : `${(Math.round(s / 6) / 10).toFixed(1)} min`);

const costText = (d: number | null): string => (d === null ? NOT_KNOWN : `$${d.toFixed(2)}`);

/** The cost of more runs: the costs of their step lines in one list, in order, and `toFixed(2)` once, as `story-done.ts` does. */
function costOfRuns(facts: RunFact[]): string {
  const lists = facts.map((f) => f.costs);
  if (lists.length === 0 || lists.some((l) => l === null)) return NOT_KNOWN;
  return `$${lists.flatMap((l) => l ?? []).reduce((a, c) => a + c, 0).toFixed(2)}`;
}

const workedOf = (facts: RunFact[]): Worked => ({ minutes: minutesText(sum(facts.map((f) => f.seconds))), cost: costOfRuns(facts) });

const fact = (k: Known, id: string): RunFact => k.facts.get(id) ?? runFact(k.input.dir, id);

const viewOf = (k: Known, id: string): RunView => k.views[id] ?? { kind: "none" };

/** The commits of a run: those of its step lines, then those of its view when it is `done`, each once. */
function commitsOfRun(k: Known, id: string): string[] {
  const v = viewOf(k, id);
  return [...new Set([...fact(k, id).commits, ...(v.kind === "done" ? v.commits : [])])];
}

/** The word of a run that is open: from the last answer line of its journal. */
function openWord(f: RunFact): string {
  const kind = f.answer?.["kind"];
  if (kind === "stop") return `stopped with ${typeof f.answer?.["name"] === "string" ? oneLine(f.answer["name"]) : "an unknown reason"}`;
  if (kind === "aborted") return "aborted";
  return kind === "done" ? "not counted: its journal says done, and its state does not" : "ended with no answer";
}

/** The word of a run, from what git and the state say of its newest run; a journal that says `done` is not enough. */
function wordOf(view: RunView, f: RunFact): string {
  switch (view.kind) {
    case "done":
      return "done";
    case "gone":
      return `not counted: the commit ${view.commit.slice(0, 7)} is not in the history of HEAD`;
    case "differs":
      return `not counted: ${oneLine(view.what)}`;
    case "broken":
      return `not counted: ${oneLine(view.why)}`;
    case "alive":
      return "at work in another process";
    case "none":
      return "did not start";
    default:
      return view.killed === true ? "ended with no answer" : openWord(f);
  }
}

function taskFact(k: Known, t: StoryTask): TaskFact {
  const base = { n: t.n, title: t.title, criteria: oneLine(t.criteria) };
  if (k.input.st.byHand.includes(t.n)) return { ...base, word: "done by hand", commits: [], runs: [] };
  const runs = k.input.st.runs.filter((r) => r.kind === "task" && r.task === t.n);
  const newest = runs.at(-1);
  if (newest === undefined) return { ...base, word: "not started", commits: [], runs: [] };
  const word = wordOf(viewOf(k, newest.id), fact(k, newest.id));
  const started = runs.filter((r) => viewOf(k, r.id).kind !== "none");
  const commits = [...new Set(runs.flatMap((r) => commitsOfRun(k, r.id)))];
  return { ...base, word, commits, runs: runs.map((r) => r.id), ...(started.length === 0 ? {} : workedOf(started.map((r) => fact(k, r.id)))) };
}

function otherRuns(k: Known): OtherRun[] {
  return k.input.st.runs.flatMap((r) => (r.kind === "task" ? [] : [{ kind: r.kind, id: r.id, word: wordOf(viewOf(k, r.id), fact(k, r.id)), ...workedOf([fact(k, r.id)]) }]));
}

/** The newest end run of a story; undefined when the story has none. */
const newestEnd = (runs: StoryRun[]): StoryRun | undefined => runs.filter((r) => r.kind === "end").at(-1);

/** The commands of the end workflow that the newest end run did not run; `ran` is false when no end run is in the story. */
function endNotRun(k: Known): StoryFacts["endNotRun"] {
  const last = newestEnd(k.input.st.runs);
  const steps = (last === undefined ? [] : fact(k, last.id).steps).map((s) => ({
    commands: (Array.isArray(s["commands"]) ? (s["commands"] as unknown[]) : []).flatMap((c) =>
      isRecord(c) && typeof c["name"] === "string" ? [{ name: c["name"], cmd: "", exit: typeof c["exit"] === "number" ? c["exit"] : null }] : [],
    ),
  }));
  return { ran: last !== undefined, names: notRunOf(k.input.plan, steps) };
}

/** The hidden lines of the step `hidden` of the newest end run. */
function hiddenOf(k: Known): string[] {
  const last = newestEnd(k.input.st.runs);
  return last === undefined ? [] : hiddenLinesOf(fact(k, last.id).steps);
}

/** What could not be read, per run: the reason of the journal, or a journal that is missing for a run that started. */
function problemsOf(k: Known, ids: string[], accepted: string[]): string[] {
  return ids.flatMap((id) => {
    const f = fact(k, id);
    // The plan run and the spec run have no view: their journal and their acceptance mark must be there.
    const gate = accepted.includes(id);
    const missing = f.missing && (gate || viewOf(k, id).kind !== "none") ? ["its journal is missing"] : [];
    const mark = gate && !existsSync(markPath(k.input.dir, id)) ? ["its acceptance mark is missing"] : [];
    return [...missing, ...mark, ...f.problems].map((p) => `${id}: ${p}`);
  });
}

/** The same warning of more runs is one entry with all their ids. */
function warnedOf(k: Known, ids: string[]): Warned[] {
  const items = ids.flatMap((run) => fact(k, run).warnings.map((text) => ({ text, run })));
  return runsByKey(items, (i) => i.text, (i) => i.run).map((g) => ({ text: g.item.text, runs: g.runs }));
}

const labelOf = (r: StoryRun, forgotten: boolean): string => {
  const what = r.kind === "task" ? `task ${r.task ?? "?"}` : r.kind === "end" ? "the end run" : "the fix run";
  return forgotten ? `${what}, forgotten by --from` : what;
};

/** The runs whose journals tell the decisions and the questions: the spec run, the plan run, the runs of the story, the forgotten ones. */
function scanRuns(k: Known, specId: string | null): ScanRun[] {
  const { st } = k.input;
  const of = (id: string, label: string, over: Partial<ScanRun> = {}): ScanRun => ({ id, label, lines: fact(k, id).lines, forgotten: false, followed: null, accepted: false, ...over });
  const followedBy = (r: StoryRun, at: number): string | null => {
    const later = r.kind === "task" ? undefined : st.runs.slice(at + 1).find((x) => x.kind !== "task" && viewOf(k, x.id).kind !== "none");
    return later === undefined ? null : `${later.kind === "end" ? "the end run" : "the fix run"} ${later.id} followed`;
  };
  return [
    ...(specId === null ? [] : [of(specId, "spec", { accepted: true })]),
    of(st.plan, "plan", { accepted: true }),
    ...st.runs.map((r, at) => of(r.id, labelOf(r, false), { followed: followedBy(r, at) })),
    ...k.forgotten.map((r) => of(r.id, labelOf(r, false), { forgotten: true })),
  ];
}

/** The label of each run of the story and of each forgotten run, by id. */
function labelsById(k: Known): Record<string, string> {
  const byId: Record<string, string> = {};
  for (const r of k.input.st.runs) byId[r.id] = labelOf(r, false);
  for (const r of k.forgotten) byId[r.id] = labelOf(r, true);
  return byId;
}

function undoOf(k: Known, specFact: RunFact | null): StoryFacts["undo"] {
  const { input } = k;
  const made: Made[] = [
    ...input.st.runs.flatMap((r) => commitsOfRun(k, r.id).map((sha) => ({ sha, label: labelOf(r, false) }))),
    ...k.forgotten.flatMap((r) => commitsOfRun(k, r.id).map((sha) => ({ sha, label: labelOf(r, true) }))),
  ];
  const found = storyCommits(input.dir, input.st.began, made, { byId: labelsById(k), byHand: [input.st.plan, ...(specFact === null ? [] : [specFact.id])] });
  const spec = specFact?.commits.at(-1) ?? (typeof specFact?.answer?.["commit"] === "string" ? specFact.answer["commit"] : null);
  return {
    began: input.st.began,
    noCommand: found.noCommand ?? found.failed,
    commits: found.commits,
    head: found.head,
    planCommit: input.plan.last.slice(0, 7),
    specCommit: spec === null ? NOT_KNOWN : spec.slice(0, 7),
  };
}

/** The run facts of the plan run, the spec run, the runs of the story and the forgotten ones. */
function known(input: ReportInput): { k: Known; specId: string | null } {
  const { dir, st } = input;
  const forgotten = st.forgotten ?? [];
  const facts = new Map<string, RunFact>();
  const read = (id: string): RunFact => {
    const f = runFact(dir, id);
    facts.set(id, f);
    return f;
  };
  const after = read(st.plan).answer?.["after"];
  const specId = typeof after === "string" && isRunId(after) ? after : null;
  if (specId !== null) read(specId);
  for (const r of [...st.runs, ...forgotten]) read(r.id);
  const views = { ...viewsOf(dir, forgotten, () => ({ leaveOut: [], reviewBase: undefined })), ...input.views };
  return { k: { input, facts, views, forgotten }, specId };
}

/** The record of the facts. May throw: `reportLine` catches. */
function storyFacts(input: ReportInput): StoryFacts {
  const { k, specId } = known(input);
  const { st, plan } = input;
  const storyIds = [...st.runs, ...k.forgotten].map((r) => r.id);
  const started = storyIds.filter((id) => viewOf(k, id).kind !== "none");
  const allIds = [...(specId === null ? [] : [specId]), st.plan, ...storyIds];
  const tasks = plan.tasks.map((t) => taskFact(k, t));
  const unguarded = allIds.filter((id) => {
    const v = viewOf(k, id);
    return fact(k, id).noGuarantee || (v.kind === "done" && v.unguarded === true);
  });
  const told = decisionFacts(input.dir, scanRuns(k, specId));
  return {
    ...told,
    planId: st.plan,
    result: input.result,
    branch: st.branch,
    tasks,
    done: tasks.filter((t) => t.word === "done" || t.word === "done by hand").length,
    byHand: tasks.filter((t) => t.word === "done by hand").length,
    others: otherRuns(k),
    story: { ...workedOf(started.map((id) => fact(k, id))), runs: started.length, forgotten: k.forgotten.filter((r) => started.includes(r.id)).length },
    plan: workedOf([fact(k, st.plan)]),
    spec: specId === null ? null : { id: specId, ...workedOf([fact(k, specId)]) },
    notRunAtEnd: notRun(plan),
    endNotRun: endNotRun(k),
    hidden: hiddenOf(k),
    evidence: evidenceOf(input.dir, newestEnd(st.runs)?.id ?? ""), // no end run: no id, no file
    handTasks: st.byHand,
    noGuarantee: unguarded,
    problems: [...problemsOf(k, allIds, [st.plan, ...(specId === null ? [] : [specId])]), ...told.problems],
    warned: warnedOf(k, allIds),
    undo: undoOf(k, specId === null ? null : fact(k, specId)),
  };
}

/** The path of the report, from the root of the project. */
const reportPath = (planId: string): string => posix.join(WORKFLOW_RUNS_DIR.split("\\").join("/"), `story-${planId}.report.md`);

/** Writes the report and returns the line to print: `report: <path>`, or the warning that it was not written. Never throws. */
export function reportLine(input: ReportInput): string {
  try {
    const text = reportText(storyFacts(input));
    writeAtomic(join(input.dir, reportPath(input.st.plan)), text);
    return `report: ${reportPath(input.st.plan)}`;
  } catch (e) {
    return `warning: the story report was not written: ${oneLine(e instanceof Error ? e.message : String(e))}`;
  }
}
