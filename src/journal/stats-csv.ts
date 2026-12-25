/** The CSV of `agent-stack stats --csv`: one line per counted run, and the safe write of the file. */
import { accessSync, closeSync, constants, fchmodSync, lstatSync, openSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { isRoleStep } from "./journal.js";
import { commitsOf, costOf } from "./stats-cost.js";
import { WORKFLOW_RUNS_DIR } from "./run-folder.js";
import type { RunSummary } from "./stats-count.js";
import type { StatsRun } from "./stats-read.js";

const HEADER = "run,workflow,end,stops,work_seconds,wait_seconds,cost_usd,unknown_cost_steps,commits,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,work_minutes,code_passes";

/** The four token cells of a run: the sums over its role steps; `unknown` in all four when a role step has no tokens. */
function tokenCells(run: StatsRun): string[] {
  const sum = [0, 0, 0, 0];
  for (const l of run.lines) {
    if (l.type !== "step" || !isRoleStep(l)) continue;
    if (l.tokens === null) return ["unknown", "unknown", "unknown", "unknown"];
    sum[0]! += l.tokens.input;
    sum[1]! += l.tokens.output;
    sum[2]! += l.tokens.cacheRead;
    sum[3]! += l.tokens.cacheWrite;
  }
  return sum.map(String);
}

/** A field as RFC 4180 has it: in quotes, with each quote doubled, when it holds a comma, a quote or a line end. */
const field = (v: string | number): string => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

/** A run with its summary from `countRuns`. */
export interface CsvRow {
  run: StatsRun;
  summary: RunSummary;
}

/** The CSV line of one run: the same summary the table counts. */
function lineOf({ run, summary: s }: CsvRow): string {
  const cost = costOf(s.costSteps);
  return [
    s.id, s.workflow, s.end, s.stops.length, Math.round(s.work), Math.round(s.wait),
    cost.unknown > 0 ? "unknown" : cost.sum.toFixed(2), cost.unknown, commitsOf(s.costSteps),
    ...tokenCells(run), (s.work / 60).toFixed(1), s.codePasses,
  ].map(field).join(",");
}

/** The CSV text of the rows, which come oldest first. */
const csvText = (rows: CsvRow[]): string => `${[HEADER, ...rows.map(lineOf)].join("\n")}\n`;

/** Is `dir` the folder `runs`, or inside it? Compared by what the folders are (device and inode), so a link, or another case of a name on a disk that ignores case, cannot get past. */
function isInside(runs: { dev: number; ino: number }, dir: string): boolean {
  for (let d = dir; ; d = dirname(d)) {
    const st = statSync(d);
    if (st.dev === runs.dev && st.ino === runs.ino) return true;
    if (dirname(d) === d) return false;
  }
}

/** The runs folder as `dev` and `ino`, or null when it does not exist. */
function runsFolder(projectDir: string): { dev: number; ino: number } | null {
  try {
    const { dev, ino } = statSync(join(resolve(projectDir), WORKFLOW_RUNS_DIR));
    return { dev, ino };
  } catch {
    return null;
  }
}

/** The older file at `target`: its mode, or null when there is none. Throws when it cannot be looked at. */
function olderMode(target: string): number | null {
  try {
    return lstatSync(target).mode & 0o777;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** Why the file may not be written, or null. Nothing is written when there is a reason. */
function refusal(target: string, projectDir: string): string | null {
  if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink() === true) return "the file is a symbolic link";
  try {
    accessSync(target, constants.W_OK);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return "the older file cannot be written";
  }
  const runs = runsFolder(projectDir);
  return runs !== null && isInside(runs, realpathSync(dirname(target))) ? "the file is inside .claude/tmp/workflow-runs/" : null;
}

/** Writes the CSV to a temp file in the same folder, then renames it, so a failed write leaves an older file whole and with its mode. Returns null, or the reason it was not written. */
export function writeCsv(file: string, rows: CsvRow[], projectDir: string): string | null {
  const target = resolve(projectDir, file);
  const tmp = join(dirname(target), `.${basename(target)}.${process.pid}.tmp`);
  let made = false;
  try {
    const bad = refusal(target, projectDir);
    if (bad !== null) return bad;
    const mode = olderMode(target);
    // "wx": it fails when the name is taken, so a temp file of someone else is never touched, and never removed.
    const fd = openSync(tmp, "wx", mode ?? 0o666);
    made = true;
    try {
      if (mode !== null) {
        try {
          fchmodSync(fd, mode);
        } catch {
          // Some disks (exFAT, SMB) keep no mode: the write goes on with the mode they give.
        }
      }
      writeFileSync(fd, csvText(rows));
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, target);
    return null;
  } catch (e) {
    if (made) rmSync(tmp, { force: true });
    return e instanceof Error ? e.message : String(e);
  }
}
