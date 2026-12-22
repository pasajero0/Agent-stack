/** Per-run call outcomes for `run --stats` (spec stats1, AC-5, AC-10, AC-15, AC-19). */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../../utils/is-record.js";
import { ROLES } from "../../core/config/lists.js";
import { classify, statsKind } from "../../../adapters/claude/call-result.js";
import { validateOutput } from "../../core/rules/schemas.js";
import type { Role, RunFile } from "../../core/types/types.js";

type CallKind = "ok" | "schema" | "max-turns" | "exec-error" | "budget" | "infra" | "killed" | "unreadable";

/** The outcome order everywhere (AC-5). */
export const CALL_KINDS: readonly CallKind[] = ["ok", "schema", "max-turns", "exec-error", "budget", "infra", "killed", "unreadable"];
/** The display order: scout, clarify, then the other roles in the order of ROLES. */
export const CALL_ROLES: readonly Role[] = ["scout", "clarify", ...ROLES.filter((r) => r !== "scout" && r !== "clarify")];

export interface RoleCalls {
  calls: number;
  outcomes: Record<CallKind, number>;
  denials: number;
}

/** One call file `readCalls` counts, with the CallKind it gives the file (metrics2 D9). */
export interface CountedCall {
  /** N from `<N>-<role>.json`. */
  n: number;
  role: Role;
  /** The file name in `calls/`. */
  name: string;
  kind: CallKind;
}

export interface RunCalls {
  roles: Record<Role, RoleCalls>;
  /** Each counted call file, in file name order; the outcome counts in `roles` are their sum. */
  files: CountedCall[];
  /** Call numbers from 1 to `calls` with no call file. */
  missing: number;
  warnings: string[];
}

/** All calls: the counted calls of every role plus the missing calls. The one place for this sum. */
export const callTotal = (c: Pick<RunCalls, "roles" | "missing">): number =>
  CALL_ROLES.reduce((s, role) => s + c.roles[role].calls, 0) + c.missing;

export const emptyRole = (): RoleCalls => ({
  calls: 0,
  outcomes: { ok: 0, schema: 0, "max-turns": 0, "exec-error": 0, budget: 0, infra: 0, killed: 0, unreadable: 0 },
  denials: 0,
});

const NAME = /^(0|[1-9][0-9]*)-(scout|clarify|spec|plan|implement|review)\.json$/;

type Read = { kind: CallKind; denials: number } | { why: string };

const HEAD_LINE = /· call (\d+)(?:\/\d+)? \.\.\.$/;
const END_LINE = /^ {3}([a-z-]+) in \d+s$/;

/** Q1: the outcome the driver logged per call number: the end line (`   ok in 5s`) after the call's head line. */
function loggedOutcomes(runDir: string): Map<number, CallKind> {
  const found = new Map<number, CallKind>();
  let text: string;
  try {
    text = readFileSync(join(runDir, "progress.log"), "utf8");
  } catch {
    return found;
  }
  let current: number | null = null;
  for (const line of text.split(/\r?\n/)) {
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const body = parts.slice(2).join("\t");
    const head = HEAD_LINE.exec(body);
    if (head) {
      current = Number(head[1]);
      continue;
    }
    const end = END_LINE.exec(body);
    if (end && current !== null) {
      const kind = fromName(end[1] as string);
      if (kind !== null) found.set(current, kind);
      current = null;
    }
  }
  return found;
}

/** A stored or logged outcome name as a CallKind; null when it is none (`unreadable` is never stored). */
function fromName(name: string): CallKind | null {
  const kind = statsKind(name);
  return CALL_KINDS.includes(kind as CallKind) && kind !== "unreadable" ? (kind as CallKind) : null;
}

function readCall(path: string, role: Role, logged: CallKind | undefined): Read {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return { why: "cannot read" };
  }
  let rec: unknown;
  try {
    rec = JSON.parse(text);
  } catch {
    return { why: "not JSON" };
  }
  if (!isRecord(rec)) return { why: "not an object" };
  if (!("result" in rec)) return { why: "no result key" };
  const result = rec["result"];
  // Q1: the outcome stored when the call ended wins; then the logged one; the schema check is the last resort.
  const stored = typeof rec["outcome"] === "string" ? fromName(rec["outcome"]) : null;
  const decided = stored ?? logged ?? null;
  if (typeof result === "string") {
    if (decided !== null) return { kind: decided, denials: 0 };
    const code = rec["exitCode"];
    if (code === null) return { kind: "killed", denials: 0 };
    if (typeof code === "number" && Number.isInteger(code)) return { kind: "infra", denials: 0 };
    return { why: "bad exitCode" };
  }
  if (!isRecord(result)) return { why: "bad result" };
  const raw = result["permission_denials"];
  const denials = Array.isArray(raw) ? raw.length : 0;
  if (decided !== null) return { kind: decided, denials };
  const out = classify(result, (v) => validateOutput(role, v));
  let kind: CallKind;
  switch (out.kind) {
    case "ok":
    case "schema":
    case "exec-error":
    case "budget":
      kind = out.kind;
      break;
    case "turns":
      kind = "max-turns";
      break;
    default:
      kind = "infra";
  }
  return { kind, denials };
}

/** Reads `<runDir>/calls/`. `live`: the run's process is alive, so call number `calls` may be in progress. */
export function readCalls(runDir: string, run: RunFile, live: boolean): RunCalls {
  const roles: Record<Role, RoleCalls> = {
    scout: emptyRole(),
    clarify: emptyRole(),
    spec: emptyRole(),
    plan: emptyRole(),
    implement: emptyRole(),
    review: emptyRole(),
  };
  const warnings: string[] = [];
  const total = run.calls;
  const files: CountedCall[] = [];
  const out: RunCalls = { roles, files, missing: 0, warnings };
  const dir = join(runDir, "calls");

  let entries: { name: string; dir: boolean }[] = [];
  if (existsSync(dir)) {
    try {
      entries = readdirSync(dir, { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory() }));
    } catch {
      out.missing = total;
      warnings.push(`${run.id}: calls/ cannot be listed`);
      return out;
    }
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const seen = new Map<number, number>();
  let log: Map<number, CallKind> | undefined;
  for (const e of entries) {
    // Q1: a folder in calls/ (an empty `.claude/` Claude Code left after a role's `cd`) is no call file: skipped, no warning.
    if (e.dir) continue;
    const m = NAME.exec(e.name);
    if (!m) {
      warnings.push(`${run.id}: calls/${e.name} is not a call file`);
      continue;
    }
    const n = Number(m[1]);
    const role = m[2] as Role; // NAME admits only the six roles
    if (n < 1 || n > total) {
      if (!(live && n > total)) warnings.push(`${run.id}: calls/${e.name} is outside 1..${total}`);
      continue;
    }
    seen.set(n, (seen.get(n) ?? 0) + 1);
    log ??= loggedOutcomes(runDir);
    const r = readCall(join(dir, e.name), role, log.get(n));
    if ("why" in r) {
      if (live && n >= total) continue;
      roles[role].calls++;
      roles[role].outcomes.unreadable++;
      files.push({ n, role, name: e.name, kind: "unreadable" });
      warnings.push(`${run.id}: calls/${e.name} is unreadable: ${r.why}`);
      continue;
    }
    roles[role].calls++;
    roles[role].outcomes[r.kind]++;
    files.push({ n, role, name: e.name, kind: r.kind });
    roles[role].denials += r.denials;
  }
  for (const [n, c] of seen) if (c > 1) warnings.push(`${run.id}: calls/${n}-*.json: more than one file`);
  for (let n = 1; n <= total; n++) {
    if (seen.has(n)) continue;
    if (live && n === total) continue;
    out.missing++;
    warnings.push(`${run.id}: calls/${n}-*.json is missing`);
  }
  return out;
}
