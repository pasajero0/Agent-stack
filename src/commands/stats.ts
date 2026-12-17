/**
 * `agent-stack stats [--since <YYYY-MM-DD>]`: reads the journals of the runner under `.claude/tmp/workflow-runs/` and prints one table.
 * It only reads; it writes no file.
 */
import { countRuns } from "../journal/stats-count.js";
import { readRuns } from "../journal/stats-read.js";
import { tableLines } from "../journal/stats-table.js";
import { outOf } from "../utils/out-of.js";

export interface StatsOptions {
  since?: string;
}

export interface StatsIo {
  projectDir?: string;
  out?: (line: string) => void;
}

/** A real day `YYYY-MM-DD`: 2026-02-30 is not one. */
function isRealDay(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m === null) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

export async function statsCommand(options: StatsOptions, io: StatsIo = {}): Promise<0 | 1> {
  const out = outOf(io);
  const since = options.since;
  if (since !== undefined && !isRealDay(since)) {
    out("error: --since needs a date like 2026-12-17");
    return 1;
  }
  const found = readRuns(io.projectDir ?? process.cwd(), since);
  if (found.runs.length === 0) {
    out(`no runs of the runner in .claude/tmp/workflow-runs/${since === undefined ? "" : ` since ${since}`}`);
    return 0;
  }
  for (const l of tableLines(countRuns(found.runs), found, since)) out(l);
  return 0;
}
