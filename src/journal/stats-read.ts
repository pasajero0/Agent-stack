/** Reads the journals of the runner for `agent-stack stats`: the valid lines of each counted run, the broken lines and the folders left out. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isRunId } from "../shared/run-id.js";
import { WORKFLOW_RUNS_DIR } from "./run-folder.js";

/** The tokens of a step: four whole numbers of 0 or more. */
interface StepTokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export type StatsLine =
  | { type: "step"; time: string; workflow: string; step: string; attempt: number; seconds: number; outcome: string; role: string | null; model: string | null; commit: string | null; cost: number | null; calls: number | null; tokens: StepTokens | null }
  | { type: "answer"; time: string; workflow: string; kind: "done" | "stop" | "aborted"; name?: string; stopKind?: "error" | "question" }
  | { type: "start"; time: string; workflow?: string };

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
      // The workflow of a start line is optional; when it is there, it is a string.
      return badField(r, [["time", isTime]]) ?? ("workflow" in r && !isStr(r["workflow"]) ? "field workflow has the wrong kind" : null);
    default:
      return "type is not step, answer or start";
  }
}

/** A valid line, or the reason it is broken. */
function parseLine(text: string): { line: StatsLine } | { reason: string } | { passed: true } {
  const r = parseObject(text);
  if (typeof r === "string") return { reason: r };
  // The yes line and the comment line of a resume (an answer of a human or of the operator) are no run line and no broken line.
  if (r["type"] === "yes" || r["type"] === "comment") return { passed: true };
  const bad = badRecord(r);
  if (bad !== null) return { reason: bad };
  // The fields were checked one by one above, so the record has the shape of StatsLine.
  const line = r as unknown as StatsLine;
  // The tokens of a step line are never a reason to skip it: a missing or bad value is unknown (null).
  if (line.type === "step") line.tokens = goodTokens(r["tokens"]);
  // The stopKind of an answer line is never a reason to skip it: only "error" and "question" are kept.
  if (line.type === "answer") {
    const k = r["stopKind"];
    if (k === "error" || k === "question") line.stopKind = k;
    else delete line.stopKind;
  }
  return { line };
}

/** The tokens of a step line when they are four whole numbers of 0 or more; null when missing, null or bad. */
function goodTokens(v: unknown): StepTokens | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const t = v as Rec;
  const whole: Check = (n) => Number.isInteger(n) && (n as number) >= 0;
  const keys = ["input", "output", "cacheRead", "cacheWrite"] as const;
  if (Object.keys(t).length !== keys.length || !keys.every((k) => whole(t[k]))) return null;
  return { input: t["input"] as number, output: t["output"] as number, cacheRead: t["cacheRead"] as number, cacheWrite: t["cacheWrite"] as number };
}

/** What a path is: `file`, `missing`, or the reason it cannot be used. */
function kindOf(path: string): "file" | "missing" | { reason: string } {
  try {
    return statSync(path).isFile() ? "file" : { reason: "not a regular file" };
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : { reason: e instanceof Error ? e.message : String(e) };
  }
}

/** Reads one journal into `out`: a counted run, or a folder left out. */
function readJournal(out: StatsRead, name: string, file: string): void {
  const kind = kindOf(file);
  if (kind === "missing") return void out.leftOut.push(`left out: ${name} — no journal.jsonl`);
  if (kind !== "file") return void out.leftOut.push(`left out: ${name} — journal.jsonl is ${kind.reason}`);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    return void out.leftOut.push(`left out: ${name} — journal.jsonl cannot be read: ${e instanceof Error ? e.message : String(e)}`);
  }
  const pieces = text.split(/\r?\n/);
  if (pieces[pieces.length - 1] === "") pieces.pop();
  const lines: StatsLine[] = [];
  pieces.forEach((piece, i) => {
    const got = parseLine(piece);
    if ("line" in got) lines.push(got.line);
    else if ("reason" in got) out.skipped.push(`skipped line: ${name}/journal.jsonl:${i + 1}: ${got.reason}`);
  });
  if (lines.length > 0) out.runs.push({ id: name, lines });
  else out.leftOut.push(`left out: ${name} — no valid line`);
}

/** A folder, or a symbolic link, of the runs folder. */
interface Entry {
  name: string;
  link: boolean;
}

/** Reads one run folder into `out`, unless it is from before `since` (YYYYMMDD). */
function readFolder(out: StatsRead, base: string, entry: Entry, since: string | undefined): void {
  const { name } = entry;
  if (!isRunId(name)) {
    out.leftOut.push(`left out: ${name} — name is not of the form r-YYYYMMDD-hhmmss`);
    return;
  }
  if (since !== undefined && name.slice(2, 10) < since) return;
  if (entry.link) {
    out.leftOut.push(`left out: ${name} — a symbolic link`);
    return;
  }
  readJournal(out, name, join(base, name, "journal.jsonl"));
}

/** The folders and links under `base`, A to Z. A missing `base` has none and no line; a `base` that is no folder, or cannot be read, has none and a line in `out`. */
function folderNames(out: StatsRead, base: string): Entry[] {
  const shown = WORKFLOW_RUNS_DIR.replace(/\\/g, "/");
  try {
    if (!statSync(base).isDirectory()) {
      out.leftOut.push(`left out: ${shown} — not a folder`);
      return [];
    }
    // A plain file is ignored. A symbolic link goes through the same list as a folder, so the same checks name it.
    const names: Entry[] = readdirSync(base, { withFileTypes: true })
      .filter((e) => e.isDirectory() || e.isSymbolicLink())
      .map((e) => ({ name: e.name, link: e.isSymbolicLink() }));
    return names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") out.leftOut.push(`left out: ${shown} — ${e instanceof Error ? e.message : String(e)}`);
    return [];
  }
}

/** The folders of the runs under `dir`, with the valid lines of each counted run. A folder from before `sinceDay` (YYYY-MM-DD) is not read. */
export function readRuns(dir: string, sinceDay: string | undefined): StatsRead {
  const out: StatsRead = { runs: [], skipped: [], leftOut: [] };
  const since = sinceDay?.replace(/-/g, "");
  const base = join(dir, WORKFLOW_RUNS_DIR);
  for (const name of folderNames(out, base)) readFolder(out, base, name, since);
  return out;
}
