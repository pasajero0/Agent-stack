/**
 * The `calls.csv` table (spec metrics2, AC-5, AC-12, AC-15). One row per call file `readCalls` counts (D9), so its
 * outcome counts equal `run --stats`. The step comes from the head-line link of steps.csv (m4). Read-only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CountedCall } from "../stats/calls.js";
import type { RunStats } from "../stats/collect.js";
import { clean } from "../stats/format.js";
import { runDir } from "../store.js";
import { type Cell, costCell, METRICS_FORMAT } from "./csv.js";
import { readCallValues, stepLinks } from "./steps-table.js";

export const CALLS_COLUMNS: readonly string[] = [
  "format",
  "run_id",
  "call_no",
  "role",
  "step_no",
  "step",
  "model",
  "effort",
  "outcome",
  "turns",
  "duration_ms",
  "cost_usd",
  "input_tokens",
  "output_tokens",
  "cache_read_tokens",
  "cache_write_tokens",
  "denials",
];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The parsed call file, or null when it cannot be read or is not a JSON object. */
function readRecord(path: string): Record<string, unknown> | null {
  try {
    const rec: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isRecord(rec) ? rec : null;
  } catch {
    return null;
  }
}

/** The argv item after `flag`; null when argv is not an array of strings or the flag has no item after it (m2). */
function flagValue(argv: unknown, flag: string): string | null {
  if (!Array.isArray(argv) || !argv.every((a) => typeof a === "string")) return null;
  const i = argv.indexOf(flag);
  const v: unknown = i < 0 ? undefined : argv[i + 1];
  return typeof v === "string" ? clean(v) : null;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

function callRow(dir: string, id: string, c: CountedCall, steps: RunStats["run"]["steps"], linked: Set<number>[] | null): Cell[] {
  const path = join(dir, "calls", c.name);
  const rec = readRecord(path);
  const argv = rec?.["argv"];
  const raw = rec?.["result"];
  const result = isRecord(raw) ? raw : null;
  const values = readCallValues(path);
  const i = linked === null ? -1 : linked.findIndex((s) => s.has(c.n));
  const step = i < 0 ? undefined : steps[i];
  const denials = result?.["permission_denials"];
  return [
    METRICS_FORMAT,
    id,
    c.n,
    c.role,
    step === undefined ? null : i + 1,
    step === undefined ? null : step.step,
    flagValue(argv, "--model"),
    flagValue(argv, "--effort"),
    c.kind,
    count(result?.["num_turns"]),
    count(result?.["duration_ms"]),
    values.cost === null ? null : costCell(values.cost),
    ...values.tokens,
    Array.isArray(denials) ? denials.length : null,
  ];
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function runRows(projectDir: string, r: RunStats): Cell[][] {
  const run = r.run;
  const steps = run.steps ?? [];
  const dir = runDir(projectDir, run.id);
  const links = r.calls.files.length > 0 ? stepLinks(dir, steps) : null;
  return [...r.calls.files]
    .sort((a, b) => a.n - b.n || byText(a.name, b.name))
    .map((c) => callRow(dir, run.id, c, steps, links?.linked ?? null));
}

/** One row per counted call file of each run, sorted by run id, call number, then file name. */
export function callsRows(projectDir: string, stats: readonly RunStats[]): Cell[][] {
  return [...stats].sort((a, b) => byText(a.run.id, b.run.id)).flatMap((r) => runRows(projectDir, r));
}
