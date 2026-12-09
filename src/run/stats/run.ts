/** `run --stats`: the entry point; reads every run folder and prints the report. Outside the step machine (ADR 0011, rule 4). */
import { outOf } from "../../utils/out-of.js";
import { readDriverTargets } from "../targets.js";
import { collectStats } from "./collect.js";
import { statsJson, statsText } from "./format.js";
import { buildSloReport, buildSplits } from "./slo.js";

export interface StatsOptions {
  projectDir: string;
  /** Where the report goes; console.log by default. */
  out?: (line: string) => void;
  now?: Date;
  json?: boolean;
}

/**
 * `run --stats [--json]` (stats1, AC-1, AC-7, AC-11; slo1 AC-1, AC-9, AC-10, AC-15): reads every run folder,
 * changes nothing; always exit 0. Read order (slo1 Contract): the run folders, then the `progress.log` of each
 * window run with `steps`, then `.claude/gates.json` once.
 */
export async function statsRun(o: StatsOptions): Promise<0> {
  const out = outOf(o);
  const collected = collectStats(o.projectDir, o.now ?? new Date());
  const splits = buildSplits(o.projectDir, collected.runs);
  // slo1 AC-10: the target warnings come before the run warnings.
  const { targets, warnings } = readDriverTargets(o.projectDir);
  const stats = { ...collected, warnings: [...warnings, ...collected.warnings] };
  const report = buildSloReport(stats.runs, targets, splits);
  if (o.json) out(JSON.stringify(statsJson(stats, report)));
  else for (const line of statsText(stats, report)) out(line);
  return 0;
}
