/** The results file of a planted measure: `evals/planted/results/<YYYY-MM-DD-HHMMSS>.json` in the real repository. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../adapters/git/git.js";
import type { DefectRecord, TableRow } from "./types.js";

/** The folder of the results files, relative to the repository. */
const RESULTS_DIR = "evals/planted/results";

/** What the file holds. `reason` is null when the measure is complete. */
export interface ResultsDoc {
  version: 1;
  startedAt: string;
  finishedAt: string;
  agentStack: string;
  commit: string;
  dirty: boolean;
  complete: boolean;
  reason: string | null;
  limits: { maxUsd: number; maxMin: number };
  costUsd: number;
  durationSec: number;
  defects: DefectRecord[];
  rows: TableRow[];
}

const two = (n: number): string => String(n).padStart(2, "0");

/** `YYYY-MM-DD-HHMMSS` in local time. */
export function stamp(d: Date): string {
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
}

/** The short sha of `HEAD` and whether the tree has changes; read before the results file exists. */
export function repoState(realDir: string): { commit: string; dirty: boolean } {
  const head = git(realDir, ["rev-parse", "--short", "HEAD"]);
  const status = git(realDir, ["status", "--porcelain"]);
  return { commit: head.ok ? head.stdout.trim() : "unknown", dirty: !status.ok || status.stdout.trim() !== "" };
}

/**
 * Writes `doc` with the flag `wx`; a taken name moves on to `-2`, `-3`. Returns the path relative to `realDir`, with `/`.
 * `at` is the time of the name.
 */
export function writeResults(realDir: string, doc: unknown, at: Date): string {
  const dir = join(realDir, RESULTS_DIR);
  mkdirSync(dir, { recursive: true });
  const base = stamp(at);
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${base}.json` : `${base}-${n}.json`;
    try {
      writeFileSync(join(dir, name), `${JSON.stringify(doc, null, 2)}\n`, { flag: "wx" });
      return `${RESULTS_DIR}/${name}`;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
}
