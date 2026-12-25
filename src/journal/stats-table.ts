/** The text of `agent-stack stats`: the table, the steps green at the first attempt, the costs, the unknown costs, the task runs, the lines skipped and the folders left out. */
import { summarize, type Group } from "./stats-count.js";
import { isUnknownCost } from "./journal.js";
import { breakdown, costCells, stepsText } from "./stats-cost.js";
import type { StatsRead } from "./stats-read.js";
import { kindsLines } from "./stats-kinds.js";
import { errorBudgetLine, taskRunsLine } from "./stats-task-runs.js";

/** `<k>/<n> (<p>%)`, the percent rounded to a whole number. */
const share = (k: number, n: number): string => `${k}/${n} (${Math.round((k / n) * 100)}%)`;

const stopsText = (g: Group): string =>
  g.stops.size === 0
    ? "—"
    : [...g.stops].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, n]) => `${name} ${n}`).join(" · ");

/** The cells of a row, in the order of the header; more columns go at the end. */
const rowOf = (g: Group): string[] => [
  g.label, String(g.runs), share(g.done, g.runs), share(g.noStop, g.runs), stopsText(g),
  `${Math.round(g.work)}s`, `${Math.round(g.wait)}s`, ...costCells(g.costSteps, g.runs),
];
const HEADER = ["workflow", "runs", "done", "no stop", "stops", "work", "wait", "cost/run", "cost/commit"];

function aligned(rows: string[][]): string[] {
  const widths = HEADER.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? "").length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ").trimEnd());
}

export function tableLines(groups: Group[], found: StatsRead, since: string | undefined, live: { liveId: string | null; budget: { target: number; warning?: string } }): string[] {
  const { liveId, budget } = live;
  const out = [`runs of the runner: ${found.runs.length}${since === undefined ? "" : ` since ${since}`}`];
  out.push(...aligned([HEADER, ...groups.map(rowOf)]));
  out.push("green at first attempt:");
  for (const g of groups) {
    out.push(`  ${g.label}: ${g.steps.length === 0 ? "—" : g.steps.map((s) => `${s.step} ${share(s.green, s.runs)}`).join(" · ")}`);
  }
  for (const key of ["role", "model"] as const) {
    out.push(`cost by ${key}:`);
    for (const g of groups) out.push(`  ${g.label}: ${breakdown(g.costSteps, key, g.runs)}`);
  }
  const unknown = (groups[groups.length - 1]?.costSteps ?? []).filter(isUnknownCost);
  if (unknown.length > 0) out.push(`unknown cost: ${stepsText(unknown.length)} (${unknown.map((s) => `${s.run} ${s.step}`).join(", ")})`);
  out.push(...kindsLines(groups));
  const summaries = found.runs.map((r) => summarize(r, liveId));
  out.push(taskRunsLine(summaries));
  if (budget.warning !== undefined) out.push(budget.warning);
  out.push(errorBudgetLine(summaries, budget.target));
  out.push(...found.skipped, ...found.leftOut);
  return out;
}
