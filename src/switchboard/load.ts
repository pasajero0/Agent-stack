/** Reads the switchboard files and gates.json of a project, checks their shape, and builds the Board from what is usable. */
import { oldNameMistake } from "./old-names.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readGatesRaw } from "../shared/gates-raw.js";
import { BOARD_DIR, filesOf, INDEX_FILE, MISSING_INDEX, type Files } from "./index-file.js";
import { shapeMistakes } from "./shape.js";
import { isRecord } from "../utils/is-record.js";
import { strings } from "./strings.js";
import { storyOf } from "./story.js";
import type { Board, Workflow, Role, Step, Story } from "./types.js";

type Obj = Record<string, unknown>;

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
  if (!isRecord(raw) || typeof raw.step !== "string") return null;
  const step: Step = { index, step: raw.step };
  if (typeof raw.role === "string") step.role = raw.role;
  else if ("role" in raw) step.malformed = true;
  if (Array.isArray(raw.run)) step.run = strings(raw.run);
  else if ("run" in raw) step.malformed = true;
  if (typeof raw.onRed === "string") step.onRed = raw.onRed;
  return step;
}

function workflowOf(raw: unknown): Workflow | null {
  if (!isRecord(raw)) return null;
  const steps = Array.isArray(raw.steps) ? raw.steps.map(stepOf).filter((s): s is Step => s !== null) : [];
  const p: Workflow = { hasAttempts: "attempts" in raw, steps };
  if (typeof raw.attempts === "number") p.attempts = raw.attempts;
  if (typeof raw.limitUsd === "number") p.limitUsd = raw.limitUsd;
  return p;
}

function mapOf<T>(data: unknown, make: (raw: unknown) => T | null): Map<string, T> {
  const out = new Map<string, T>();
  if (!isRecord(data)) return out;
  for (const [name, raw] of Object.entries(data)) {
    if (name === "$schema") continue;
    const v = make(raw);
    if (v !== null) out.set(name, v);
  }
  return out;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** The keys of `raw` among `keys` that hold a text. */
function texts<K extends string>(raw: Obj, keys: K[]): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const k of keys) if (typeof raw[k] === "string") out[k] = raw[k];
  return out;
}

/** A missing or wrong `agent`, `model` or `writes` is named by the shape check; here it becomes empty. */
function roleOf(raw: unknown): Role | null {
  if (!isRecord(raw)) return null;
  return {
    agent: text(raw.agent),
    model: text(raw.model),
    ...texts(raw, ["effort"]),
    ...(isRecord(raw.onRetry) ? { onRetry: texts(raw.onRetry, ["model", "effort"]) } : {}),
    writes: strings(raw.writes),
    ...(Array.isArray(raw.skills) ? { skills: strings(raw.skills) } : {}),
  };
}

/** The gate of one workflow; a wrong shape is named by the shape check, here it becomes an empty list. */
const gateOf = (raw: unknown): string[] | null => (isRecord(raw) ? strings(raw.after) : null);

type Commands = Pick<Board, "commands" | "gatesProblem">;

/** The `commands` of `.claude/gates.json`, or why they are unknown. `loadRunnerConfig` keeps only the six names the
 * runner knows; a step may use any name. */
function commandsOf(dir: string, mistakes: string[]): Commands {
  const commands = new Map<string, string[]>();
  const raw = readGatesRaw(dir);
  if (!raw.ok) return { commands, gatesProblem: existsSync(raw.path) ? `it cannot be read (${raw.why})` : "the file is missing" };
  for (const [name, value] of Object.entries(isRecord(raw.value) && isRecord(raw.value.commands) ? raw.value.commands : {})) {
    const list = strings([value].flat());
    commands.set(name, list);
    if (list.length < [value].flat().length) mistakes.push(`gates.json: commands.${name} must be a text or a list of texts`);
  }
  return commands.size > 0 ? { commands } : { commands, gatesProblem: 'it has no commands under "commands"' };
}

/** A file with no workflow or no role in it is a mistake: there is nothing to run. */
function emptyMistake(file: string, data: unknown, what: string): string[] {
  if (!isRecord(data) || Object.keys(data).some((k) => k !== "$schema")) return [];
  return [`${file}: the file names no ${what}; write one`];
}

export interface Loaded {
  /** Null when the index cannot be used: no file is read then, and the mistakes say why. */
  board: Board | null;
  /** The mistakes of reading and of the shape; the rules add more. */
  mistakes: string[];
}

/** The files of the index, or null (the mistakes say why). The index is read here once; a run never reads it again. */
function indexFiles(dir: string, mistakes: string[]): Files | null {
  if (!existsSync(join(dir, BOARD_DIR, INDEX_FILE))) {
    mistakes.push(MISSING_INDEX);
    return null;
  }
  const read = readJson(dir, `${BOARD_DIR}/${INDEX_FILE}`, INDEX_FILE, mistakes);
  if (!read.ok) return null;
  const old = oldNameMistake(read.value, join(dir, BOARD_DIR));
  if (old !== null) {
    mistakes.push(old);
    return null;
  }
  return filesOf(dir, read.value, mistakes);
}

/** The gates file, when the index names one: read, checked for its shape, and made a map. */
function gatesOf(dir: string, files: Files, mistakes: string[]): Map<string, string[]> {
  if (files.gates === undefined) return new Map();
  const read = readJson(dir, `${BOARD_DIR}/${files.gates}`, files.gates, mistakes);
  if (!read.ok) return new Map();
  mistakes.push(...shapeMistakes("gates", files.gates, read.value));
  return mapOf(read.value, gateOf);
}

/** The story file, when the index names one: read, checked for its shape, and made a `Story`; null with a mistake when it is no good. */
function storyIn(dir: string, files: Files, mistakes: string[]): Story | null {
  if (files.story === undefined) return null;
  const read = readJson(dir, `${BOARD_DIR}/${files.story}`, files.story, mistakes);
  if (!read.ok) return null;
  const shape = shapeMistakes("story", files.story, read.value);
  mistakes.push(...shape);
  return shape.length > 0 ? null : storyOf(read.value);
}

export function loadBoard(projectDir: string): Loaded {
  const mistakes: string[] = [];
  const files = indexFiles(projectDir, mistakes);
  if (files === null) return { board: null, mistakes };
  const pRead = readJson(projectDir, `${BOARD_DIR}/${files.workflows}`, files.workflows, mistakes);
  const rRead = readJson(projectDir, `${BOARD_DIR}/${files.roles}`, files.roles, mistakes);
  if (pRead.ok) mistakes.push(...shapeMistakes("workflows", files.workflows, pRead.value));
  if (rRead.ok) mistakes.push(...shapeMistakes("roles", files.roles, rRead.value));
  const pData = pRead.ok ? pRead.value : undefined;
  const rData = rRead.ok ? rRead.value : undefined;
  mistakes.push(...emptyMistake(files.workflows, pData, "workflow"), ...emptyMistake(files.roles, rData, "role"));
  const gates = commandsOf(projectDir, mistakes);
  return {
    board: { files, workflows: mapOf(pData, workflowOf), roles: isRecord(rData) ? mapOf(rData, roleOf) : null, gates: gatesOf(projectDir, files, mistakes), story: storyIn(projectDir, files, mistakes), ...gates },
    mistakes,
  };
}
