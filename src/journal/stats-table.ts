/** Prints the table of `agent-stack stats`: runs, ends, stops, the steps green at the first attempt, the lines skipped and the folders left out. */
import type { Group } from "./stats-count.js";
import { breakdown, costCells, isUnknown } from "./stats-cost.js";
import type { StatsRead } from "./stats-read.js";

/** `<k>/<n> (<p>%)`, the percent rounded to a whole number. */
const share = (k: number, n: number): string => `${k}/${n} (${Math.round((k / n) * 100)}%)`;

const stopsText = (g: Group): string =>
  g.stops.size === 0
    ? "—"
    : [...g.stops].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, n]) => `${name} ${n}`).join(" · ");

/** The cells of a row, in the order of the header; more columns go at the end. */
const rowOf = (g: Group): string[] => [
  g.name, String(g.runs), share(g.done, g.runs), share(g.noStop, g.runs), stopsText(g),
  `${Math.round(g.work)}s`, `${Math.round(g.wait)}s`, ...costCells(g.costSteps, g.runs),
];
const HEADER = ["workflow", "runs", "done", "no stop", "stops", "work", "wait", "cost/run", "cost/commit"];

function aligned(rows: string[][]): string[] {
  const widths = HEADER.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? "").length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ").trimEnd());
}

export function tableLines(groups: Group[], found: StatsRead, since: string | undefined): string[] {
  const out = [`runs of the runner: ${found.runs.length}${since === undefined ? "" : ` since ${since}`}`];
  out.push(...aligned([HEADER, ...groups.map(rowOf)]));
  out.push("green at first attempt:");
  for (const g of groups) {
    out.push(`  ${g.name}: ${g.steps.length === 0 ? "—" : g.steps.map((s) => `${s.step} ${share(s.green, s.runs)}`).join(" · ")}`);
  }
  for (const key of ["role", "model"] as const) {
    out.push(`cost by ${key}:`);
    for (const g of groups) out.push(`  ${g.name}: ${breakdown(g.costSteps, key, g.runs)}`);
  }
  const unknown = (groups[groups.length - 1]?.costSteps ?? []).filter(isUnknown);
  if (unknown.length > 0) out.push(`unknown cost: ${unknown.length} step(s) (${unknown.map((s) => `${s.run} ${s.step}`).join(", ")})`);
  out.push(...found.skipped, ...found.leftOut);
  return out;
}
