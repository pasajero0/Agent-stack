/** Costs for `agent-stack stats`: cost per run and per commit of a group, a role or a model, and the steps whose cost is unknown. */

export interface CostStep {
  run: string;
  step: string;
  role: string | null;
  model: string | null;
  commit: string | null;
  cost: number | null;
  calls: number | null;
}

interface Cost {
  /** The sum of the known costs. */
  sum: number;
  /** Role steps with a known cost. */
  known: number;
  /** Role steps whose cost or calls is null. */
  unknown: number;
}

/** A step with a role whose cost or calls is null. */
export const isUnknown = (s: CostStep): boolean => s.role !== null && (s.cost === null || s.calls === null);

function costOf(steps: CostStep[]): Cost {
  const c: Cost = { sum: 0, known: 0, unknown: 0 };
  for (const s of steps) {
    if (s.role === null) continue;
    if (s.cost === null || s.calls === null) c.unknown++;
    else {
      c.known++;
      c.sum += s.cost;
    }
  }
  return c;
}

/** The number of distinct commits of the steps. */
const commitsOf = (steps: CostStep[]): number => new Set(steps.map((s) => s.commit).filter((c) => c !== null)).size;

/** The cost shared by `n`; `—` when `n` is 0. */
function per(c: Cost, n: number): string {
  if (n === 0) return "—";
  if (c.unknown > 0 && c.known === 0) return `unknown (${c.unknown} steps)`;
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
    if (s.role === null) continue;
    const name = (key === "role" ? s.role : s.model) ?? "unknown model";
    by.set(name, [...(by.get(name) ?? []), s]);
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
