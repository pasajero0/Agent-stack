/**
 * `agent-stack metrics [--out <dir>]` (spec metrics1, AC-1, AC-11; metrics2, AC-1, AC-13):
 * writes three files: evals.csv, defects.csv and health.csv. Changes no source file.
 */
import * as nodeFs from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { type Cell, toCsv } from "../journal/csv.js";
import { EVALS_COLUMNS, evalsTable } from "../journal/evals-table.js";
import { DEFECTS_COLUMNS, defectsTable } from "../journal/defects-table.js";
import { HEALTH_COLUMNS, healthTable } from "../journal/health-table.js";
import { clean } from "../journal/clean.js";
import { outOf } from "../utils/out-of.js";

/** The default out folder, relative to the repo. */
const METRICS_DIR = join("docs", "metrics");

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

  const evals = evalsTable(projectDir);
  const defects = defectsTable(projectDir);
  const health = healthTable(projectDir);
  for (const line of [...evals.skipped, ...defects.skipped, ...health.skipped]) out(clean(line));

  const tables: [string, readonly string[], Cell[][]][] = [
    ["evals.csv", EVALS_COLUMNS, evals.rows],
    ["defects.csv", DEFECTS_COLUMNS, defects.rows],
    ["health.csv", HEALTH_COLUMNS, health.rows],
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
