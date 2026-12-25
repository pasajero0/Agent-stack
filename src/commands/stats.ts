/**
 * `agent-stack stats [--since <YYYY-MM-DD>] [--csv <file>]`: reads the journals of the runner under `.claude/tmp/workflow-runs/` and prints one table.
 * It writes only the `--csv` file, never under `.claude/tmp/workflow-runs/`.
 */
import { countRuns } from "../journal/stats-count.js";
import { writeCsv } from "../journal/stats-csv.js";
import { readRuns, type StatsRead } from "../journal/stats-read.js";
import { tableLines } from "../journal/stats-table.js";
import { readLock } from "../runner/lock-file.js";
import { errorBudget } from "../switchboard/run-config.js";
import { outOf } from "../utils/out-of.js";
import { pidAlive } from "../utils/pid-alive.js";

export interface StatsOptions {
  since?: string;
  csv?: string;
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

/** No run is counted: the lines left out and skipped come first, then the one line that says so. */
function sayNoRuns(found: StatsRead, since: string | undefined, out: (line: string) => void): void {
  for (const l of [...found.skipped, ...found.leftOut]) out(l);
  out(`no runs of the runner in .claude/tmp/workflow-runs/${since === undefined ? "" : ` since ${since}`}`);
}

/** The id of the run of a live lock; null with no lock, a bad lock or a dead pid. */
function liveRunId(projectDir: string): string | null {
  const lock = readLock(projectDir);
  return lock !== null && pidAlive(lock.pid) ? lock.id : null;
}

export async function statsCommand(options: StatsOptions, io: StatsIo = {}): Promise<0 | 1> {
  const out = outOf(io);
  const since = options.since;
  if (since !== undefined && !isRealDay(since)) {
    out("error: --since needs a date like 2026-12-17");
    return 1;
  }
  const projectDir = io.projectDir ?? process.cwd();
  const found = readRuns(projectDir, since);
  if (found.runs.length === 0) {
    sayNoRuns(found, since, out);
    return 0;
  }
  const liveId = liveRunId(projectDir);
  const counted = countRuns(found.runs, liveId);
  for (const l of tableLines(counted.groups, found, since, { liveId, budget: errorBudget(projectDir) })) out(l);
  if (options.csv === undefined) return 0;
  const rows = found.runs.flatMap((run, i) => {
    const summary = counted.summaries[i];
    return summary === undefined ? [] : [{ run, summary }];
  });
  const bad = writeCsv(options.csv, rows, projectDir);
  if (bad !== null) {
    out(`error: csv not written: ${bad}`);
    return 1;
  }
  out(`csv: ${options.csv} (${found.runs.length} runs)`);
  return 0;
}
