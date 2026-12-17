/** Reads the journals of the runner for `agent-stack stats`: the valid lines of each counted run, the broken lines and the folders left out. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { WORKFLOW_RUNS_DIR } from "./run-folder.js";

export type StatsLine =
  | { type: "step"; time: string; workflow: string; step: string; attempt: number; seconds: number; outcome: string; role: string | null; model: string | null; commit: string | null; cost: number | null; calls: number | null }
  | { type: "answer"; time: string; workflow: string; kind: "done" | "stop" | "aborted"; name?: string }
  | { type: "start"; time: string };

export interface StatsRun {
  id: string;
  lines: StatsLine[];
}

export interface StatsRead {
  runs: StatsRun[];
  /** One text per broken line: `skipped line: ...`. */
  skipped: string[];
  /** One text per folder left out: `left out: ...`. */
  leftOut: string[];
}

type Rec = Record<string, unknown>;
type Check = (v: unknown) => boolean;

const isStr: Check = (v) => typeof v === "string";
const isTime: Check = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
const isNum: Check = (v) => typeof v === "number" && Number.isFinite(v);
const orNull = (c: Check): Check => (v) => v === null || c(v);

const STEP_FIELDS: Array<[string, Check]> = [
  ["time", isTime], ["workflow", isStr], ["step", isStr],
  ["attempt", (v) => Number.isInteger(v) && (v as number) >= 1],
  ["seconds", (v) => isNum(v) && (v as number) >= 0],
  ["outcome", isStr], ["role", orNull(isStr)], ["model", orNull(isStr)], ["commit", orNull(isStr)], ["cost", orNull(isNum)], ["calls", orNull(isNum)],
];
const ANSWER_FIELDS: Array<[string, Check]> = [
  ["time", isTime], ["workflow", isStr], ["kind", (v) => v === "done" || v === "stop" || v === "aborted"],
];

/** The first field of `fields` that is missing or of the wrong kind, as a reason; null when all are right. */
function badField(rec: Rec, fields: Array<[string, Check]>): string | null {
  for (const [name, ok] of fields) {
    if (!(name in rec)) return `field ${name} is missing`;
    if (!ok(rec[name])) return `field ${name} has the wrong kind`;
  }
  return null;
}

/** The text as a JSON object, or the reason it is not one. */
function parseObject(text: string): Rec | string {
  let rec: unknown;
  try {
    rec = JSON.parse(text);
  } catch {
    return "not JSON";
  }
  return typeof rec === "object" && rec !== null && !Array.isArray(rec) ? (rec as Rec) : "not a JSON object";
}

/** Why an answer line is broken, or null when it is valid. */
function badAnswer(r: Rec): string | null {
  const bad = badField(r, ANSWER_FIELDS);
  if (bad !== null) return bad;
  return r["kind"] === "stop" && !isStr(r["name"]) ? "field name is missing or has the wrong kind" : null;
}

/** Why a record is not a valid line, or null when it is valid. */
function badRecord(r: Rec): string | null {
  switch (r["type"]) {
    case "step":
      return badField(r, STEP_FIELDS);
    case "answer":
      return badAnswer(r);
    case "start":
      return badField(r, [["time", isTime]]);
    default:
      return "type is not step, answer or start";
  }
}

/** A valid line, or the reason it is broken. */
function parseLine(text: string): { line: StatsLine } | { reason: string } {
  const r = parseObject(text);
  if (typeof r === "string") return { reason: r };
  const bad = badRecord(r);
  // The fields were checked one by one above, so the record has the shape of StatsLine.
  return bad === null ? { line: r as unknown as StatsLine } : { reason: bad };
}

const RUN_ID = /^r-(\d{8})-\d{6}$/;

/** Reads one journal into `out`: a counted run, or a folder left out. */
function readJournal(out: StatsRead, name: string, file: string): void {
  const pieces = readFileSync(file, "utf8").split(/\r?\n/);
  if (pieces[pieces.length - 1] === "") pieces.pop();
  const lines: StatsLine[] = [];
  pieces.forEach((text, i) => {
    const got = parseLine(text);
    if ("line" in got) lines.push(got.line);
    else out.skipped.push(`skipped line: ${name}/journal.jsonl:${i + 1}: ${got.reason}`);
  });
  if (lines.some((l) => l.type !== "start")) out.runs.push({ id: name, lines });
  else out.leftOut.push(`left out: ${name} — ${lines.length === 0 ? "no valid line" : "no step or answer line"}`);
}

/** Reads one run folder into `out`, unless it is from before `since` (YYYYMMDD). */
function readFolder(out: StatsRead, base: string, name: string, since: string | undefined): void {
  const day = RUN_ID.exec(name)?.[1];
  if (day === undefined) {
    out.leftOut.push(`left out: ${name} — name is not of the form r-YYYYMMDD-hhmmss`);
    return;
  }
  if (since !== undefined && day < since) return;
  const file = join(base, name, "journal.jsonl");
  if (existsSync(file)) readJournal(out, name, file);
  else out.leftOut.push(`left out: ${name} — no journal.jsonl`);
}

/** The folders of the runs under `dir`, with the valid lines of each counted run. A folder from before `sinceDay` (YYYY-MM-DD) is not read. */
export function readRuns(dir: string, sinceDay: string | undefined): StatsRead {
  const out: StatsRead = { runs: [], skipped: [], leftOut: [] };
  const base = join(dir, WORKFLOW_RUNS_DIR);
  if (!existsSync(base)) return out;
  const since = sinceDay?.replace(/-/g, "");
  const names = readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  for (const name of names) readFolder(out, base, name, since);
  return out;
}
