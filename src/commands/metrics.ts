/**
 * `agent-stack metrics [--out <dir>]` (spec metrics1, AC-1, AC-8, AC-11, AC-12, AC-14; metrics2, AC-1, AC-13, AC-14):
 * writes nine files: runs.csv, steps.csv, stops.csv, gates.csv, calls.csv, evals.csv, defects.csv, health.csv and
 * tasks.csv (0.6.10).
 * Reads runs only through `collectStats`; writes nothing under the runs folder and changes no source file.
 * `agent-stack metrics archive <version>` lives in `run/metrics/archive.ts`; this file holds its commander action.
 */
import * as nodeFs from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { commitLines } from "../run/adapters/git/git.js";
import { archiveRuns } from "../run/reports/metrics/archive.js";
import { type Cell, toCsv } from "../run/reports/metrics/csv.js";
import { RUNS_COLUMNS, runsRows } from "../run/reports/metrics/runs-table.js";
import { STEPS_COLUMNS, stepsRows } from "../run/reports/metrics/steps-table.js";
import { STOPS_COLUMNS, stopsRows } from "../run/reports/metrics/stops-table.js";
import { GATES_COLUMNS, gatesRows } from "../run/reports/metrics/gates-table.js";
import { CALLS_COLUMNS, callsRows } from "../run/reports/metrics/calls-table.js";
import { EVALS_COLUMNS, evalsTable } from "../run/reports/metrics/evals-table.js";
import { DEFECTS_COLUMNS, defectsTable } from "../run/reports/metrics/defects-table.js";
import { HEALTH_COLUMNS, healthTable } from "../run/reports/metrics/health-table.js";
import { TASKS_COLUMNS, tasksRows } from "../run/reports/metrics/tasks-table.js";
import { collectStats } from "../run/reports/stats/collect.js";
import { clean } from "../run/reports/stats/format.js";
import { outOf } from "../utils/out-of.js";

/** The default out folder, relative to the repo. */
export const METRICS_DIR = join("docs", "metrics");

export interface MetricsOptions {
  /** `--out <dir>`: the folder for the nine files; relative to the repo. */
  out?: string;
}

/** The fs calls `metrics` makes to write; injectable so a test can prove temp + rename and a failed write. */
export interface MetricsFs {
  mkdirSync: (path: string, options: { recursive: true }) => void;
  writeFileSync: (path: string, data: string) => void;
  renameSync: (from: string, to: string) => void;
  rmSync: (path: string, options: { force: true }) => void;
}

const realFs: MetricsFs = {
  mkdirSync: (p, o) => {
    nodeFs.mkdirSync(p, o);
  },
  writeFileSync: (p, d) => nodeFs.writeFileSync(p, d),
  renameSync: (a, b) => nodeFs.renameSync(a, b),
  rmSync: (p, o) => nodeFs.rmSync(p, o),
};

export interface MetricsIo {
  projectDir?: string;
  out?: (line: string) => void;
  /** Passed to `collectStats`; no cell depends on it (AC-12, D6). */
  now?: Date;
  fs?: MetricsFs;
}

/** `path` relative to the repo when it is inside it, else as it is. */
function shown(projectDir: string, path: string): string {
  const r = relative(projectDir, path);
  return r === "" || r === ".." || r.startsWith(`..${sep}`) || isAbsolute(r) ? path : r;
}

/** Writes a temp file in the same folder, then renames it into place. On failure removes the temp file. */
function writeAtomic(fs: MetricsFs, path: string, text: string): boolean {
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, path);
    return true;
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // Nothing more to do: the failure is reported by the caller.
    }
    return false;
  }
}

export async function metricsCommand(options: MetricsOptions, io: MetricsIo = {}): Promise<0 | 1> {
  const projectDir = io.projectDir ?? process.cwd();
  const out = outOf(io);
  const fs = io.fs ?? realFs;
  const folder = resolve(projectDir, options.out ?? METRICS_DIR);

  const stats = collectStats(projectDir, io.now ?? new Date());
  // D4: a live run is left out of every run table.
  const counted = stats.runs.filter((r) => r.status !== "running");
  for (const r of stats.runs) if (r.status === "running") out(clean(`left out: ${r.run.id} is live`));
  for (const k of stats.skipped) out(clean(`skipped: ${k.id} — ${k.reason}`));

  const evals = evalsTable(projectDir);
  const defects = defectsTable(projectDir);
  const health = healthTable(projectDir);
  for (const line of [...evals.skipped, ...defects.skipped, ...health.skipped]) out(clean(line));

  const tables: [string, readonly string[], Cell[][]][] = [
    ["runs.csv", RUNS_COLUMNS, runsRows(counted, (commit) => commitLines(projectDir, commit))],
    ["steps.csv", STEPS_COLUMNS, stepsRows(projectDir, counted)],
    ["stops.csv", STOPS_COLUMNS, stopsRows(counted)],
    ["gates.csv", GATES_COLUMNS, gatesRows(counted)],
    ["calls.csv", CALLS_COLUMNS, callsRows(projectDir, counted)],
    ["evals.csv", EVALS_COLUMNS, evals.rows],
    ["defects.csv", DEFECTS_COLUMNS, defects.rows],
    ["health.csv", HEALTH_COLUMNS, health.rows],
    ["tasks.csv", TASKS_COLUMNS, tasksRows(projectDir, counted)],
  ];

  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch {
    out(`cannot write ${shown(projectDir, folder)}`);
    return 1;
  }
  for (const [name, columns, rows] of tables) {
    const path = join(folder, name);
    if (!writeAtomic(fs, path, toCsv(columns, rows))) {
      out(`cannot write ${shown(projectDir, path)}`);
      return 1;
    }
    out(`wrote ${shown(projectDir, path)} (${rows.length} rows)`);
  }
  return 0;
}

/** Commander action: runs and exits with the command's code. */
export async function metricsAction(options: MetricsOptions): Promise<void> {
  process.exit(await metricsCommand(options));
}

/** Commander action of `metrics archive <version>` (AC-5, AC-9, AC-10): exits 0, or 1 when refused. */
export async function metricsArchiveAction(version: string): Promise<void> {
  process.exit(await archiveRuns(version));
}
