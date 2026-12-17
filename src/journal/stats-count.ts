/** Counts the runs of the runner for each workflow and for all: ends, stops and the steps green at the first attempt. */
import type { CostStep } from "./stats-cost.js";
import type { StatsLine, StatsRun } from "./stats-read.js";

interface StepCount {
  step: string;
  /** Runs whose first line of this step has attempt 1 and outcome ok. */
  green: number;
  /** Runs with a line of this step. */
  runs: number;
}

export interface Group {
  /** The workflow, or `all`. */
  name: string;
  runs: number;
  done: number;
  /** Runs with no stop. */
  noStop: number;
  /** Each stop once, by name. */
  stops: Map<string, number>;
  steps: StepCount[];
  /** Sum of `seconds` of the step lines. */
  work: number;
  /** Seconds between each stop and the start of the next line. */
  wait: number;
  /** Every step line of the group, for the costs. */
  costSteps: CostStep[];
}

type StepLineOf = Extract<StatsLine, { type: "step" }>;

const newGroup = (name: string): Group => ({ name, runs: 0, done: 0, noStop: 0, stops: new Map(), steps: [], work: 0, wait: 0, costSteps: [] });

/** The start of a line in ms: a step line is written when the step ends. */
const startOf = (l: StatsLine): number => Date.parse(l.time) - (l.type === "step" ? l.seconds * 1000 : 0);

/** Adds the work seconds, the wait seconds and the step lines of a run. */
function addTime(g: Group, run: StatsRun): void {
  run.lines.forEach((l, i) => {
    if (l.type === "step") {
      g.work += l.seconds;
      const { role, model, commit, cost, calls } = l;
      g.costSteps.push({ run: run.id, step: l.step, role, model, commit, cost, calls });
    }
    const next = run.lines[i + 1];
    if (l.type === "answer" && l.kind === "stop" && next !== undefined) {
      g.wait += Math.max(0, (startOf(next) - Date.parse(l.time)) / 1000);
    }
  });
}

/** The first step line of each step name of a run: step name → was it green. */
function firstLines(run: StatsRun): Map<string, boolean> {
  const first = new Map<string, boolean>();
  for (const l of run.lines) {
    if (l.type !== "step" || first.has(l.step)) continue;
    first.set(l.step, isGreen(l));
  }
  return first;
}

const isGreen = (l: StepLineOf): boolean => l.attempt === 1 && l.outcome === "ok";

/** Counts the end of a run and its stops. */
function addEnd(g: Group, run: StatsRun): void {
  const answers = run.lines.filter((l): l is Extract<StatsLine, { type: "answer" }> => l.type === "answer");
  if (answers[answers.length - 1]?.kind === "done") g.done++;
  const stops = answers.filter((a) => a.kind === "stop");
  if (stops.length === 0) g.noStop++;
  for (const s of stops) {
    const name = s.name ?? "";
    g.stops.set(name, (g.stops.get(name) ?? 0) + 1);
  }
}

/** Counts the steps of a run: r and g of each step. */
function addSteps(g: Group, run: StatsRun): void {
  for (const [step, green] of firstLines(run)) {
    let c = g.steps.find((x) => x.step === step);
    if (c === undefined) {
      c = { step, green: 0, runs: 0 };
      g.steps.push(c);
    }
    c.runs++;
    if (green) c.green++;
  }
}

function addRun(g: Group, run: StatsRun): void {
  g.runs++;
  addEnd(g, run);
  addSteps(g, run);
  addTime(g, run);
}

/** The workflow of a run: that of its first step or answer line. */
const workflowOf = (run: StatsRun): string => {
  for (const l of run.lines) if (l.type !== "start") return l.workflow;
  return "";
};

/** One group for each workflow, A to Z, then `all`. `runs` come oldest first. */
export function countRuns(runs: StatsRun[]): Group[] {
  const by = new Map<string, Group>();
  const all = newGroup("all");
  for (const run of runs) {
    const w = workflowOf(run);
    let g = by.get(w);
    if (g === undefined) {
      g = newGroup(w);
      by.set(w, g);
    }
    addRun(g, run);
    addRun(all, run);
  }
  all.steps.sort((a, b) => (a.step < b.step ? -1 : a.step > b.step ? 1 : 0));
  return [...[...by.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)), all];
}
