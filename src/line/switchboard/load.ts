/** Reads the switchboard files and gates.json of a project, checks their shape, and builds the Board from what is usable. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { shapeMistakes } from "./shape.js";
import type { Board, Pipeline, Role, Step, Stop } from "./types.js";

const BOARD_DIR = ".agents/switchboard";
export const PIPELINES_FILE = "pipelines.json";
export const ROLES_FILE = "roles.json";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

type Read = { ok: true; value: unknown } | { ok: false };

/** The parsed file; the JSON value `null` is a value (ok), a file that cannot be read is not (`ok: false`, a mistake line). */
function readJson(dir: string, rel: string, label: string, mistakes: string[]): Read {
  const path = join(dir, rel);
  if (!existsSync(path)) {
    mistakes.push(`${label}: the file is missing; write ${rel}`);
    return { ok: false };
  }
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, "utf8")) as unknown };
  } catch (e) {
    mistakes.push(`${label}: not valid JSON (${e instanceof Error ? e.message : String(e)}); fix the text`);
    return { ok: false };
  }
}

function stepOf(raw: unknown, index: number): Step | null {
  if (!isObj(raw) || typeof raw.step !== "string") return null;
  const step: Step = { index, step: raw.step };
  if (typeof raw.role === "string") step.role = raw.role;
  else if ("role" in raw) step.malformed = true;
  if (Array.isArray(raw.run)) step.run = strings(raw.run);
  else if ("run" in raw) step.malformed = true;
  if (typeof raw.onRed === "string") step.onRed = raw.onRed;
  return step;
}

function stopsOf(raw: unknown): Stop[] {
  return isObj(raw) ? Object.entries(raw).map(([name, q]) => ({ name, question: typeof q === "string" ? q : "" })) : [];
}

function pipelineOf(raw: unknown): Pipeline | null {
  if (!isObj(raw)) return null;
  const steps = Array.isArray(raw.steps) ? raw.steps.map(stepOf).filter((s): s is Step => s !== null) : [];
  const p: Pipeline = { hasAttempts: "attempts" in raw, steps, stops: stopsOf(raw.stops) };
  if (typeof raw.attempts === "number") p.attempts = raw.attempts;
  return p;
}

function mapOf<T>(data: unknown, make: (raw: unknown) => T | null): Map<string, T> {
  const out = new Map<string, T>();
  if (!isObj(data)) return out;
  for (const [name, raw] of Object.entries(data)) {
    if (name === "$schema") continue;
    const v = make(raw);
    if (v !== null) out.set(name, v);
  }
  return out;
}

const roleOf = (raw: unknown): Role | null => (isObj(raw) ? { writes: strings(raw.writes) } : null);

/** The names under `commands` of `.claude/gates.json`, or why they are unknown. It copies `readGatesRaw` in
 * src/run/core/config/gates-raw.ts, to be merged when the old driver is removed. */
function commandNames(dir: string): { names: string[]; problem?: string } {
  const path = join(dir, ".claude", "gates.json");
  if (!existsSync(path)) return { names: [], problem: "the file is missing" };
  let gates: unknown;
  try {
    gates = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    return { names: [], problem: `it cannot be read (${e instanceof Error ? e.message : String(e)})` };
  }
  const names = isObj(gates) && isObj(gates.commands) ? Object.keys(gates.commands) : [];
  return names.length > 0 ? { names } : { names, problem: 'it has no commands under "commands"' };
}

/** A file with no pipeline or no role in it is a mistake: there is nothing to run. */
function emptyMistake(file: string, data: unknown, what: string): string[] {
  if (!isObj(data) || Object.keys(data).some((k) => k !== "$schema")) return [];
  return [`${file}: the file names no ${what}; write one`];
}

export interface Loaded {
  board: Board;
  /** The mistakes of reading and of the shape; the rules add more. */
  mistakes: string[];
}

export function loadBoard(projectDir: string): Loaded {
  const mistakes: string[] = [];
  const pRead = readJson(projectDir, `${BOARD_DIR}/${PIPELINES_FILE}`, PIPELINES_FILE, mistakes);
  const rRead = readJson(projectDir, `${BOARD_DIR}/${ROLES_FILE}`, ROLES_FILE, mistakes);
  if (pRead.ok) mistakes.push(...shapeMistakes("pipelines", PIPELINES_FILE, pRead.value));
  if (rRead.ok) mistakes.push(...shapeMistakes("roles", ROLES_FILE, rRead.value));
  const pData = pRead.ok ? pRead.value : undefined;
  const rData = rRead.ok ? rRead.value : undefined;
  mistakes.push(...emptyMistake(PIPELINES_FILE, pData, "pipeline"), ...emptyMistake(ROLES_FILE, rData, "role"));
  const gates = commandNames(projectDir);
  return {
    board: {
      pipelines: mapOf(pData, pipelineOf),
      roles: isObj(rData) ? mapOf(rData, roleOf) : null,
      commands: gates.names,
      ...(gates.problem !== undefined ? { gatesProblem: gates.problem } : {}),
    },
    mistakes,
  };
}
