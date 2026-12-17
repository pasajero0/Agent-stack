/** The CSV of `agent-stack stats --csv`: one line per counted run, and the safe write of the file. */
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { countRuns } from "./stats-count.js";
import { isUnknown } from "./stats-cost.js";
import { WORKFLOW_RUNS_DIR } from "./run-folder.js";
import type { StatsLine, StatsRun } from "./stats-read.js";

const HEADER = "run,workflow,end,stops,work_seconds,wait_seconds,cost_usd,unknown_cost_steps,commits";

/** How the run ends: the kind of its last answer line, or `open` with none. */
function endOf(run: StatsRun): string {
  const answers = run.lines.filter((l): l is Extract<StatsLine, { type: "answer" }> => l.type === "answer");
  return answers[answers.length - 1]?.kind ?? "open";
}

function lineOf(run: StatsRun): string {
  const groups = countRuns([run]);
  const all = groups[groups.length - 1];
  const steps = all?.costSteps ?? [];
  const unknown = steps.filter(isUnknown).length;
  const sum = steps.reduce((n, s) => (s.role !== null && !isUnknown(s) ? n + (s.cost ?? 0) : n), 0);
  const stops = run.lines.filter((l) => l.type === "answer" && l.kind === "stop").length;
  const commits = new Set(steps.map((s) => s.commit).filter((c) => c !== null)).size;
  return [
    run.id, groups[0]?.name ?? "", endOf(run), stops, Math.round(all?.work ?? 0), Math.round(all?.wait ?? 0),
    unknown > 0 ? "unknown" : sum.toFixed(2), unknown, commits,
  ].join(",");
}

/** The CSV text of the runs, which come oldest first. */
function csvText(runs: StatsRun[]): string {
  return `${[HEADER, ...runs.map(lineOf)].join("\n")}\n`;
}

/** Is `dir` the folder `base` or inside it? Compared at a folder boundary. */
function isInside(base: string, dir: string): boolean {
  const rel = relative(base, dir);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** The real path of `p`; when `p` is missing, the real path of its nearest folder that exists plus the rest. */
function realOrNear(p: string): string {
  if (existsSync(p)) return realpathSync(p);
  return join(realOrNear(dirname(p)), basename(p));
}

/** Writes the CSV in one call. Returns null, or the reason it was not written. Nothing is written when the path is refused. */
export function writeCsv(file: string, runs: StatsRun[], projectDir: string): string | null {
  try {
    const target = resolve(projectDir, file);
    const dir = realpathSync(dirname(target));
    const runsDir = realOrNear(join(resolve(projectDir), WORKFLOW_RUNS_DIR));
    const real = existsSync(target) ? realpathSync(target) : join(dir, basename(target));
    if (isInside(runsDir, dir) || isInside(runsDir, real)) return "the file is inside .claude/tmp/workflow-runs/";
    writeFileSync(target, csvText(runs));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
