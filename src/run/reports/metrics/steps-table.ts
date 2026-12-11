/**
 * The `steps.csv` table (spec metrics1, AC-3, AC-7). One row per step entry. Calls link to a step entry by the
 * head lines of `progress.log` in its step window (D2); token cells sum the top-level `result.usage` (m1).
 * Read-only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../../utils/is-record.js";
import { times } from "../../core/rules/time.js";
import { parseTaskStep } from "../../core/rules/task-step.js";
import type { RunStats } from "../stats/collect.js";
import { runDir } from "../../core/run-file/store.js";
import type { RunFile } from "../../core/types/types.js";
import { type Cell, costCell, METRICS_FORMAT } from "./csv.js";

export const STEPS_COLUMNS: readonly string[] = [
  "format",
  "run_id",
  "step_no",
  "step",
  "task",
  "start",
  "seconds",
  "calls",
  "cost_usd",
  "input_tokens",
  "output_tokens",
  "cache_read_tokens",
  "cache_write_tokens",
  "reads",
];

/** The `result.usage` fields of the four token columns, in column order (m1). */
const USAGE_FIELDS = ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"] as const;

/** Head line (spec Terms): links call N to the step entry whose window holds the line's time. */
const HEAD = /^-> .* · call ([1-9][0-9]*)(\/[0-9]+)? \.\.\.$/;
const READ = "· Read ";

/** The task id of a task step (`implement|checks|review|related|commit:<id>`), else null. */
export const stepTask = (step: string): string | null => parseTaskStep(step)?.task ?? null;
/** A call file name, as `readCalls` admits it (stats1). */
const CALL_NAME = /^(0|[1-9][0-9]*)-(scout|clarify|spec|plan|implement|review)\.json$/;

interface LogLine {
  at: number;
  text: string;
}

/** `progress.log` as `Progress` writes it: `<ISO time>\t<step>\t<text>`. Null when it cannot be read. */
function readLog(dir: string): LogLine[] | null {
  let text: string;
  try {
    text = readFileSync(join(dir, "progress.log"), "utf8");
  } catch {
    return null;
  }
  const out: LogLine[] = [];
  for (const line of text.split("\n")) {
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const at = Date.parse(parts[0] as string);
    if (Number.isNaN(at)) continue;
    out.push({ at, text: parts.slice(2).join("\t") });
  }
  return out;
}

/** What one call file gives a step row: cost and the four token fields, each null when unknown (AC-7). */
export interface CallValues {
  cost: number | null;
  tokens: (number | null)[];
}

const UNKNOWN: CallValues = { cost: null, tokens: USAGE_FIELDS.map(() => null) };

/** The call files of a run by number; a number with more than one file is unknown. */
export function listCalls(dir: string): Map<number, string[]> {
  const byNo = new Map<number, string[]>();
  let names: string[];
  try {
    names = readdirSync(join(dir, "calls"));
  } catch {
    return byNo;
  }
  for (const name of names) {
    const m = CALL_NAME.exec(name);
    if (!m) continue;
    const n = Number(m[1]);
    byNo.set(n, [...(byNo.get(n) ?? []), name]);
  }
  return byNo;
}

/** Cost and the four token fields of one call file (m1, AC-7); metrics2 calls.csv reuses it. */
export function readCallValues(path: string): CallValues {
  let rec: unknown;
  try {
    rec = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return UNKNOWN;
  }
  if (!isRecord(rec)) return UNKNOWN;
  const result = rec["result"];
  if (!isRecord(result)) return UNKNOWN;
  const usage = isRecord(result["usage"]) ? result["usage"] : {};
  const cost = result["total_cost_usd"];
  return {
    cost: typeof cost === "number" && Number.isFinite(cost) ? cost : null,
    tokens: USAGE_FIELDS.map((f) => {
      const v = usage[f];
      return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
    }),
  };
}

/** Seconds of an ended entry, as `times` counts them; null when `end` is null (D6). */
export function entrySeconds(run: RunFile, entry: RunFile["steps"][number]): number | null {
  if (entry.end === null) return null;
  const t = times({ ...run, steps: [entry] });
  return t.workSec + t.waitSec;
}

/**
 * True when the window of step entry `i` holds `at`. A window is start..end, both included; an open entry ends
 * just before the next entry's start; only the last open entry has no end.
 */
export function windowHolds(steps: RunFile["steps"], i: number, at: number): boolean {
  const s = steps[i];
  if (s === undefined || Number.isNaN(at)) return false;
  const start = Date.parse(s.start);
  if (Number.isNaN(start) || at < start) return false;
  if (s.end !== null) {
    const end = Date.parse(s.end);
    return !Number.isNaN(end) && at <= end;
  }
  const next = steps[i + 1];
  if (next === undefined) return true;
  const nextStart = Date.parse(next.start);
  return Number.isNaN(nextStart) || at < nextStart;
}

/** The index of the step entry whose window holds `at`, or -1. The earlier entry wins. */
function windowOf(steps: RunFile["steps"], at: number): number {
  for (let i = 0; i < steps.length; i++) if (windowHolds(steps, i, at)) return i;
  return -1;
}

const add = (sum: number | null, v: number | null): number | null => (sum === null || v === null ? null : sum + v);

/** The start line of a check, as `checkName` writes it; group 1 is set for the rerun of a red check. */
const CHECK = /^check(?: \d+\/\d+)?( rerun)? · /;

/** Per step entry: its linked calls (by head line), its reads, its started checks and the reruns among them. */
export interface StepLinks {
  linked: Set<number>[];
  reads: number[];
  checks: number[];
  reruns: number[];
}

/** The head-line link of a run folder's `progress.log` (D2); null when it cannot be read. */
export function stepLinks(dir: string, steps: RunFile["steps"]): StepLinks | null {
  const log = readLog(dir);
  if (log === null) return null;
  const linked: Set<number>[] = steps.map(() => new Set<number>());
  const reads: number[] = steps.map(() => 0);
  const checks: number[] = steps.map(() => 0);
  const reruns: number[] = steps.map(() => 0);
  for (const line of log) {
    const isRead = line.text.startsWith(READ);
    const m = HEAD.exec(line.text);
    const check = CHECK.exec(line.text);
    if (!isRead && !m && !check) continue;
    const i = windowOf(steps, line.at);
    if (i < 0) continue;
    if (isRead) reads[i] = (reads[i] ?? 0) + 1;
    if (m) linked[i]?.add(Number(m[1]));
    if (check) checks[i] = (checks[i] ?? 0) + 1;
    if (check?.[1] !== undefined) reruns[i] = (reruns[i] ?? 0) + 1;
  }
  return { linked, reads, checks, reruns };
}

function runRows(projectDir: string, r: RunStats): Cell[][] {
  const run = r.run;
  const steps = run.steps ?? [];
  const dir = runDir(projectDir, run.id);
  const log = stepLinks(dir, steps);
  const linked = log?.linked ?? [];
  const reads = log?.reads ?? [];
  const files = log !== null && linked.some((s) => s.size > 0) ? listCalls(dir) : new Map<number, string[]>();
  const values = (n: number): CallValues => {
    const names = files.get(n);
    if (names === undefined || names.length !== 1) return UNKNOWN;
    return readCallValues(join(dir, "calls", names[0] as string));
  };

  return steps.map((s, i) => {
    let cost: number | null = null;
    let tokens: (number | null)[] = USAGE_FIELDS.map(() => null);
    if (log !== null) {
      cost = 0;
      tokens = USAGE_FIELDS.map(() => 0);
      for (const n of linked[i] ?? []) {
        const v = values(n);
        cost = add(cost, v.cost);
        tokens = tokens.map((sum, k) => add(sum, v.tokens[k] ?? null));
      }
    }
    return [
      METRICS_FORMAT,
      run.id,
      i + 1,
      s.step,
      stepTask(s.step),
      s.start,
      entrySeconds(run, s),
      log === null ? null : (linked[i]?.size ?? 0),
      cost === null ? null : costCell(cost),
      ...tokens,
      log === null ? null : (reads[i] ?? 0),
    ];
  });
}

/** One row per step entry of each run, sorted by run id, then by `step_no`. */
export function stepsRows(projectDir: string, stats: readonly RunStats[]): Cell[][] {
  return [...stats]
    .sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0))
    .flatMap((r) => runRows(projectDir, r));
}
