/**
 * The `evals.csv` table (spec metrics2, AC-6, AC-13, AC-15). One row per `*.json` file directly in `evals/results/`,
 * as `scripts/eval/report.mjs` writes it. A bad file is named in `skipped`, never in a row. Read-only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { clean } from "../stats/format.js";
import { type Cell, costCell, METRICS_FORMAT } from "./csv.js";

export const EVALS_COLUMNS: readonly string[] = [
  "format",
  "file",
  "started_at",
  "release",
  "commit",
  "dirty",
  "k",
  "tasks",
  "tries",
  "pass1",
  "pass_k",
  "cost_usd",
  "cost_unknown_calls",
  "duration_sec",
];

export interface EvalsTable {
  rows: Cell[][];
  skipped: string[];
}

const RESULTS_DIR = ["evals", "results"];
const RESULTS_REL = RESULTS_DIR.join("/");

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Free text goes through `clean`; a number is kept as held; anything else is an empty cell. */
function held(v: unknown): Cell {
  if (typeof v === "string") return clean(v);
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

const text = (v: unknown): Cell => (typeof v === "string" ? clean(v) : null);

function yesNo(v: unknown): Cell {
  return v === true ? "yes" : v === false ? "no" : null;
}

function rowOf(file: string, rec: Record<string, unknown>): Cell[] {
  const totals = isRecord(rec["totals"]) ? rec["totals"] : {};
  const cost = totals["costUsd"];
  return [
    METRICS_FORMAT,
    clean(file),
    text(rec["startedAt"]),
    text(rec["agentStack"]),
    text(rec["commit"]),
    yesNo(rec["dirty"]),
    held(rec["k"]),
    held(totals["tasks"]),
    held(totals["tries"]),
    held(totals["pass1"]),
    held(totals["passK"]),
    typeof cost === "number" && Number.isFinite(cost) ? costCell(cost) : null,
    held(totals["costUnknownCalls"]),
    held(totals["durationSec"]),
  ];
}

/** The time of a startedAt value; NaN when it is not a string or not a time. */
const timeOf = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : Number.NaN);

/** Rows sorted by startedAt as a time, then file name; a startedAt that is not a time sorts last. */
export function evalsTable(projectDir: string): EvalsTable {
  const dir = join(projectDir, ...RESULTS_DIR);
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return { rows: [], skipped: code === "ENOENT" || code === "ENOTDIR" ? [] : [`skipped: ${RESULTS_REL} — cannot read`] };
  }
  const found: { file: string; time: number; row: Cell[] }[] = [];
  const skipped: string[] = [];
  for (const file of [...names].sort(byText)) {
    const shown = `${RESULTS_REL}/${clean(file)}`;
    let raw: string;
    try {
      raw = readFileSync(join(dir, file), "utf8");
    } catch {
      skipped.push(`skipped: ${shown} — cannot read`);
      continue;
    }
    let rec: unknown;
    try {
      rec = JSON.parse(raw);
    } catch {
      skipped.push(`skipped: ${shown} — not JSON`);
      continue;
    }
    if (!isRecord(rec) || rec["version"] !== 1) {
      skipped.push(`skipped: ${shown} — unknown version`);
      continue;
    }
    found.push({ file, time: timeOf(rec["startedAt"]), row: rowOf(file, rec) });
  }
  found.sort((a, b) => {
    const an = Number.isNaN(a.time);
    const bn = Number.isNaN(b.time);
    if (an !== bn) return an ? 1 : -1;
    return (an ? 0 : a.time - b.time) || byText(a.file, b.file);
  });
  return { rows: found.map((f) => f.row), skipped };
}
