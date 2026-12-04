/** The measure columns of `runs.csv` (task Q1). Values come from the run file and git only. */
import { git } from "../git.js";
import type { RunFile } from "../types.js";
import type { Cell } from "./csv.js";

export const MEASURE_COLUMNS: readonly string[] = [
  "changed_lines",
  "test_sec",
  "model_sec",
  "min_per_100_lines",
  "description",
];

const TEST_KINDS: readonly string[] = ["base-check", "checks"];
const MODEL_KINDS: readonly string[] = ["implement", "review", "spec", "plan", "scout", "clarify"];

/** Insertions plus deletions of the run's task commits. A commit git cannot show adds nothing; binary files count 0. */
export function changedLines(projectDir: string, run: RunFile): number {
  let total = 0;
  for (const t of run.tasks) {
    if (t.commit === null || t.commit === "empty") continue;
    const r = git(projectDir, ["show", "--numstat", "--format=", "--no-renames", t.commit]);
    if (!r.ok) continue;
    for (const line of r.stdout.split(/\r?\n/)) {
      const [added, deleted] = line.split("\t");
      total += (Number(added) || 0) + (Number(deleted) || 0);
    }
  }
  return total;
}

/** Seconds of the ended entries whose step kind (the part before `:`) is in `kinds`; gates never match. */
function secondsOf(run: RunFile, kinds: readonly string[]): number {
  let sec = 0;
  for (const s of run.steps ?? []) {
    if (s.end === null || !kinds.includes(s.step.split(":")[0] ?? "")) continue;
    sec += Math.max(0, Math.round((Date.parse(s.end) - Date.parse(s.start)) / 1000));
  }
  return sec;
}

/** The five cells; `workSec` is the run's work seconds (null when the run has no steps). */
export function measureCells(projectDir: string | undefined, run: RunFile, workSec: number | null): Cell[] {
  const lines = projectDir === undefined ? null : changedLines(projectDir, run);
  const none = (run.steps ?? []).length === 0;
  const perHundred =
    lines === null || lines === 0 || workSec === null ? null : Math.round((workSec / 60 / lines) * 100 * 100) / 100;
  return [
    lines,
    none ? null : secondsOf(run, TEST_KINDS),
    none ? null : secondsOf(run, MODEL_KINDS),
    perHundred,
    (run.description ?? "").replace(/\s*[\r\n]+\s*/g, " ").trim(),
  ];
}
