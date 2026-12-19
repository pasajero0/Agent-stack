/** Costs for `agent-stack stats`: the sum of the known costs, the commits, cost per run and per commit, and the steps whose cost is unknown. */
import { isRoleStep, isUnknownCost } from "./journal.js";

export interface CostStep {
  run: string;
  step: string;
  role: string | null;
  model: string | null;
  commit: string | null;
  cost: number | null;
  calls: number | null;
}

export interface Cost {
  /** The sum of the known costs. */
  sum: number;
  /** Role steps with a known cost. */
  known: number;
  /** Role steps whose cost or calls is null. */
  unknown: number;
}

/** The sum of the known costs, and the numbers of role steps with a known and an unknown cost. A step with no role is not counted. */
export function costOf(steps: CostStep[]): Cost {
  const c: Cost = { sum: 0, known: 0, unknown: 0 };
  for (const s of steps) {
    if (!isRoleStep(s)) continue;
    if (isUnknownCost(s)) c.unknown++;
    else {
      c.known++;
      c.sum += s.cost ?? 0;
    }
  }
  return c;
}

/** The number of distinct commits of the steps. */
export const commitsOf = (steps: CostStep[]): number => new Set(steps.map((s) => s.commit).filter((c) => c !== null)).size;

/** `1 step`, `2 steps`. */
export const stepsText = (n: number): string => `${n} step${n === 1 ? "" : "s"}`;

/** The cost shared by `n`; `—` when `n` is 0. */
function per(c: Cost, n: number): string {
  if (n === 0) return "—";
  if (c.unknown > 0 && c.known === 0) return `unknown (${stepsText(c.unknown)})`;
  return `${c.unknown > 0 ? "at least " : ""}$${(c.sum / n).toFixed(2)}`;
}

/** The cells cost/run and cost/commit of a group. */
export function costCells(steps: CostStep[], runs: number): [string, string] {
  const c = costOf(steps);
  return [per(c, runs), per(c, commitsOf(steps))];
}

/** One item for each role or model of the role steps, A to Z: `<name> <cost>/run · <cost>/commit`. Runs and commits are those of the group. */
export function breakdown(steps: CostStep[], key: "role" | "model", runs: number): string {
  const commits = commitsOf(steps);
  const by = new Map<string, CostStep[]>();
  for (const s of steps) {
    if (!isRoleStep(s)) continue;
    const name = (key === "role" ? s.role : s.model) ?? "unknown model";
    const list = by.get(name) ?? [];
    list.push(s);
    by.set(name, list);
  }
  const names = [...by.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (names.length === 0) return "—";
  return names
    .map((n) => {
      const c = costOf(by.get(n) ?? []);
      return `${n} ${per(c, runs)}/run · ${per(c, commits)}/commit`;
    })
    .join(" · ");
}
