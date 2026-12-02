/**
 * The `health.csv` table (spec metrics2, AC-8, AC-13, AC-15). One row per key of the `metrics` map of each line
 * of `.claude/tmp/health.jsonl`. Lines in file order, keys sorted by name. The limit comes from the line's own
 * `limits` map, never from gates.json (D2). Read-only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { clean } from "../stats/format.js";
import { type Cell, METRICS_FORMAT } from "./csv.js";

export const HEALTH_COLUMNS: readonly string[] = ["format", "at", "commit", "run_id", "measure", "value", "limit", "broke"];

export interface HealthTable {
  rows: Cell[][];
  skipped: string[];
}

const HEALTH_REL = ".claude/tmp/health.jsonl";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): Cell => (typeof v === "string" && v !== "" ? clean(v) : null);
const num = (v: unknown): Cell => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function healthTable(projectDir: string): HealthTable {
  let raw: string;
  try {
    raw = readFileSync(join(projectDir, HEALTH_REL), "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return { rows: [], skipped: code === "ENOENT" || code === "ENOTDIR" ? [] : [`skipped: ${HEALTH_REL} — cannot read`] };
  }
  const rows: Cell[][] = [];
  const skipped: string[] = [];
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      parsed = undefined;
    }
    if (!isObject(parsed) || !isObject(parsed["metrics"])) {
      skipped.push(`skipped: ${HEALTH_REL}:${i + 1} — not a health line`);
      continue;
    }
    const metrics = parsed["metrics"];
    const limits = isObject(parsed["limits"]) ? parsed["limits"] : {};
    const broken = parsed["broken"];
    for (const key of Object.keys(metrics).sort()) {
      rows.push([
        METRICS_FORMAT,
        text(parsed["at"]),
        text(parsed["sha"]),
        text(parsed["run"]),
        clean(key),
        num(metrics[key]),
        num(limits[key]),
        Array.isArray(broken) ? (broken.includes(key) ? "yes" : "no") : null,
      ]);
    }
  }
  return { rows, skipped };
}
