/** Counts the runs of the runner: one summary for each run, then one group for each workflow and for all. The table and the CSV both read the summaries. */
import type { CostStep } from "./stats-cost.js";
import { stopKindOf } from "./stats-kinds.js";
import type { StatsLine, StatsRun } from "./stats-read.js";

type StepLineOf = Extract<StatsLine, { type: "step" }>;
type AnswerOf = Extract<StatsLine, { type: "answer" }>;

type End = "done" | "stop" | "aborted" | "open";

/** What one run is, counted once. */
export interface RunSummary {
  id: string;
  workflow: string;
  /** The `kind` of the last answer line; `open` with none. */
  end: End;
  /** The name of each stop. */
  stops: string[];
  /** The kind of each stop, in the order of `stops`: the valid `stopKind` of its line, else null. */
  stopKinds: Array<"error" | "question" | null>;
  /** The run was aborted, or has no answer line and is not the live run. */
  killed: boolean;
  /** Sum of `seconds` of the step lines. */
  work: number;
  /** The step lines with the step name of the first step line of the run. */
  codePasses: number;
  /** Seconds between each stop and the start of the next line. */
  wait: number;
  /** Step name → is the first line of that step green. */
  steps: Map<string, boolean>;
  /** Every step line, for the costs. */
  costSteps: CostStep[];
}

interface StepCount {
  step: string;
  /** Runs whose first line of this step is green. */
  green: number;
  /** Runs with a line of this step. */
  runs: number;
}

export interface Group {
  /** The workflow, or `all`. */
  name: string;
  /** What the table shows as the name: a workflow named `all` is `all (workflow)`, never the row of all runs. */
  label: string;
  runs: number;
  done: number;
  /** Runs that ended `done` with no stop. */
  noStop: number;
  /** Each stop once, by name. */
  stops: Map<string, number>;
  /** Error stops by name, with `killed` for killed runs. */
  errors: Map<string, number>;
  /** Rule questions by name. */
  questions: Map<string, number>;
  /** Stops of an unknown kind by name. */
  other: Map<string, number>;
  steps: StepCount[];
  work: number;
  wait: number;
  costSteps: CostStep[];
}

const ALL = "all";
const newGroup = (name: string, label: string): Group => ({ name, label, runs: 0, done: 0, noStop: 0, stops: new Map(), errors: new Map(), questions: new Map(), other: new Map(), steps: [], work: 0, wait: 0, costSteps: [] });

/** The rule of the column `no stop`: the run ended `done` and its journal has no stop. An aborted or an open run does not count. */
const isNoStop = (s: RunSummary): boolean => s.end === "done" && s.stops.length === 0;

/** The rule of a step that is green at the first attempt: its first line has `outcome` `ok`. `attempt` is the round of the whole run, so it is not read. */
const isGreen = (l: StepLineOf): boolean => l.outcome === "ok";

/** The start of a line in ms: a step line is written when the step ends. */
const startOf = (l: StatsLine): number => Date.parse(l.time) - (l.type === "step" ? l.seconds * 1000 : 0);

/** The workflow of a run: that of its first line that has one; `unknown workflow` when none has. */
const workflowOf = (run: StatsRun): string => {
  for (const l of run.lines) if (l.workflow !== undefined) return l.workflow;
  return "unknown workflow";
};

/** The wait seconds: from each stop to the start of the next line. A stop with no later line adds 0. */
function waitOf(lines: StatsLine[]): number {
  let wait = 0;
  lines.forEach((l, i) => {
    const next = lines[i + 1];
    if (l.type === "answer" && l.kind === "stop" && next !== undefined) wait += Math.max(0, (startOf(next) - Date.parse(l.time)) / 1000);
  });
  return wait;
}

/** The first step line of each step name of a run: step name → was it green. */
function firstLines(lines: StatsLine[]): Map<string, boolean> {
  const first = new Map<string, boolean>();
  for (const l of lines) if (l.type === "step" && !first.has(l.step)) first.set(l.step, isGreen(l));
  return first;
}

/**
 * The code passes of a run: the step lines whose step name equals the step name of the first step line of the run.
 * Each new attempt goes back to the first step, so the first step is the code pass. No step name stands in the
 * code, because the workflow is data. A run with no step line has 0 passes.
 */
function codePassesOf(steps: { step: string }[]): number {
  const first = steps[0]?.step;
  return first === undefined ? 0 : steps.filter((l) => l.step === first).length;
}

/** One run, counted once. `liveId` is the id of the run of a live lock, or null. */
export function summarize(run: StatsRun, liveId: string | null): RunSummary {
  const answers = run.lines.filter((l): l is AnswerOf => l.type === "answer");
  const steps = run.lines.filter((l): l is StepLineOf => l.type === "step");
  return {
    id: run.id,
    workflow: workflowOf(run),
    end: answers[answers.length - 1]?.kind ?? "open",
    stops: answers.filter((a) => a.kind === "stop").map((a) => a.name ?? ""),
    stopKinds: answers.filter((a) => a.kind === "stop").map((a) => a.stopKind ?? null),
    killed: answers.length === 0 ? run.id !== liveId : answers[answers.length - 1]?.kind === "aborted",
    work: steps.reduce((n, l) => n + l.seconds, 0),
    codePasses: codePassesOf(steps),
    wait: waitOf(run.lines),
    steps: firstLines(run.lines),
    costSteps: steps.map(({ step, role, model, commit, cost, calls }) => ({ run: run.id, step, role, model, commit, cost, calls })),
  };
}

function addRun(g: Group, s: RunSummary): void {
  g.runs++;
  if (s.end === "done") g.done++;
  if (isNoStop(s)) g.noStop++;
  s.stops.forEach((name, i) => {
    g.stops.set(name, (g.stops.get(name) ?? 0) + 1);
    const kind = stopKindOf(name, s.stopKinds[i] ?? null);
    const into = kind === "error" ? g.errors : kind === "question" ? g.questions : g.other;
    into.set(name, (into.get(name) ?? 0) + 1);
  });
  if (s.killed) g.errors.set("killed", (g.errors.get("killed") ?? 0) + 1);
  for (const [step, green] of s.steps) {
    let c = g.steps.find((x) => x.step === step);
    if (c === undefined) {
      c = { step, green: 0, runs: 0 };
      g.steps.push(c);
    }
    c.runs++;
    if (green) c.green++;
  }
  g.work += s.work;
  g.wait += s.wait;
  g.costSteps.push(...s.costSteps);
}

const byName = (a: Group, b: Group): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** One group for each workflow, A to Z, then `all`; and the summary of each run, in the order of `runs`. `runs` come oldest first. */
export function countRuns(runs: StatsRun[], liveId: string | null): { groups: Group[]; summaries: RunSummary[] } {
  const by = new Map<string, Group>();
  const all = newGroup(ALL, ALL);
  const summaries: RunSummary[] = [];
  for (const run of runs) {
    const s = summarize(run, liveId);
    summaries.push(s);
    let g = by.get(s.workflow);
    if (g === undefined) {
      g = newGroup(s.workflow, s.workflow === ALL ? `${ALL} (workflow)` : s.workflow);
      by.set(s.workflow, g);
    }
    addRun(g, s);
    addRun(all, s);
  }
  all.steps.sort((a, b) => (a.step < b.step ? -1 : a.step > b.step ? 1 : 0));
  return { groups: [...by.values()].sort(byName).concat(all), summaries };
}
