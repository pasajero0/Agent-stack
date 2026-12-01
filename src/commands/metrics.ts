/**
 * `agent-stack metrics [--out <dir>]` (spec metrics1, AC-1, AC-8, AC-11, AC-12, AC-14): writes runs.csv, steps.csv
 * and stops.csv from the run records. Reads runs only through `collectStats`; writes nothing under the runs folder.
 * `agent-stack metrics archive <version>` lives in `run/metrics/archive.ts`; this file holds its commander action.
 */
import * as nodeFs from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { archiveRuns } from "../run/metrics/archive.js";
import { type Cell, toCsv } from "../run/metrics/csv.js";
import { RUNS_COLUMNS, runsRows } from "../run/metrics/runs-table.js";
import { STEPS_COLUMNS, stepsRows } from "../run/metrics/steps-table.js";
import { STOPS_COLUMNS, stopsRows } from "../run/metrics/stops-table.js";
import { collectStats } from "../run/stats/collect.js";
import { clean } from "../run/stats/format.js";

/** The default out folder, relative to the repo. */
export const METRICS_DIR = join("docs", "metrics");

export interface MetricsOptions {
  /** `--out <dir>`: the folder for the three files; relative to the repo. */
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
  const out = io.out ?? ((line: string) => console.log(line));
  const fs = io.fs ?? realFs;
  const folder = resolve(projectDir, options.out ?? METRICS_DIR);

  const stats = collectStats(projectDir, io.now ?? new Date());
  // D4: a live run is left out of all three files.
  const counted = stats.runs.filter((r) => r.status !== "running");
  for (const r of stats.runs) if (r.status === "running") out(clean(`left out: ${r.run.id} is live`));
  for (const k of stats.skipped) out(clean(`skipped: ${k.id} — ${k.reason}`));

  const tables: [string, readonly string[], Cell[][]][] = [
    ["runs.csv", RUNS_COLUMNS, runsRows(counted)],
    ["steps.csv", STEPS_COLUMNS, stepsRows(projectDir, counted)],
    ["stops.csv", STOPS_COLUMNS, stopsRows(counted)],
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
