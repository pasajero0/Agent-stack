/**
 * The default switchboard: the files of `templates/switchboard/default/` that `generate` and `init` write to `.agents/switchboard/`
 * of a project, and that `update` writes when the folder is missing. The switchboard is the human's: a folder that exists is never
 * written into, except `schema/`. The package owns `schema/` and rewrites its files on every `generate`, `init` and `update`.
 */
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { oldNameMistake } from "../switchboard/old-names.js";
import { BOARD_DIR, INDEX_FILE, SCHEMA_DIR, isPlainName } from "../switchboard/index-file.js";
import { SCHEMA_NAMES, schemaDir } from "../switchboard/shape.js";
import { ACCEPTED_DIR } from "../guards/acceptance-mark.js";
import { isBuiltIn } from "../switchboard/words.js";
import { isRecord } from "../utils/is-record.js";
import { log } from "../utils/logger.js";
import type { GeneratedFile } from "./types.js";

type Step = Record<string, unknown>;

/** The folder of the default: `default/` inside the schema folder of the package, found by the one helper of the shape check. */
const defaultDir = (): string => join(schemaDir(), "default");

/** A command of gates.json counts when it is a text, or a list with a text, that is not blank. */
function hasCommand(value: unknown): boolean {
  return [value].flat().some((t) => typeof t === "string" && t.trim() !== "");
}

/** The nearest step with a role before position `at` of the original steps, or null. */
function roleBefore(steps: Step[], at: number): string | null {
  for (let i = at - 1; i >= 0; i--) {
    const s = steps[i]!;
    if (typeof s["role"] === "string" && typeof s["step"] === "string") return s["step"];
  }
  return null;
}

function adaptSteps(steps: Step[], commands: Record<string, unknown>): Step[] {
  const kept = (name: string): boolean => isBuiltIn(name) || hasCommand(commands[name]);
  const gone = new Map<string, number>(); // a removed step: its place in the original steps
  const left: Step[] = [];
  steps.forEach((s, at) => {
    const run = Array.isArray(s["run"]) ? s["run"].filter((n): n is string => typeof n === "string") : null;
    if (run === null) {
      left.push({ ...s });
      return;
    }
    const still = run.filter(kept);
    if (still.length > 0) left.push({ ...s, run: still });
    else if (typeof s["step"] === "string") gone.set(s["step"], at);
  });
  // An onRed that names a removed step goes to the nearest role step before the place of that step; with none before, the key goes.
  return left.map((s) => {
    const target = s["onRed"];
    const at = typeof target === "string" ? gone.get(target) : undefined;
    if (at === undefined) return s;
    const { onRed: _drop, ...rest } = s;
    const role = roleBefore(steps, at);
    return role === null ? rest : { ...rest, onRed: role };
  });
}

/** The default workflows with every name in a `run` list left out whose command is empty or missing; a step with no name left goes. Input is not changed. */
function adaptWorkflows(workflows: unknown, commands: Record<string, unknown>): unknown {
  if (!isRecord(workflows)) return workflows;
  const out: Record<string, unknown> = {};
  for (const [name, p] of Object.entries(workflows)) {
    out[name] = isRecord(p) && Array.isArray(p["steps"]) ? { ...p, steps: adaptSteps(p["steps"].filter(isRecord), commands) } : p;
  }
  return out;
}

/** The default story file with every name in `atEnd` left out whose command is empty or missing: the same rule as for a `run` list. Input is not changed. */
function adaptStory(story: unknown, commands: Record<string, unknown>): unknown {
  if (!isRecord(story) || !Array.isArray(story["atEnd"])) return story;
  return { ...story, atEnd: story["atEnd"].filter((n) => typeof n === "string" && !isBuiltIn(n) && hasCommand(commands[n])) };
}

/** What each default file becomes for the commands of the project; a file with no entry is written as it is. */
const ADAPT: Record<string, (value: unknown, commands: Record<string, unknown>) => unknown> = {
  "workflows.json": adaptWorkflows,
  "story.json": adaptStory,
};

/** The default files, ready to write: the workflows and the story file adapted to `commands` of the project, the others as they are. `dir` is a test seam: where the default is read from. */
export function defaultFiles(commands: Record<string, unknown>, dir: string = defaultDir()): GeneratedFile[] {
  return ["switchboard.json", "workflows.json", "roles.json", "gates.json", "story.json"].map((name) => {
    const text = readFileSync(join(dir, name), "utf-8");
    const adapt = ADAPT[name];
    const content = adapt === undefined ? text : JSON.stringify(adapt(JSON.parse(text), commands), null, 2) + "\n";
    return { path: `${BOARD_DIR}/${name}`, content, action: "create" };
  });
}

/** The `commands` of `.claude/gates.json` in the project; none when the file cannot be read. */
export function commandsOf(projectDir: string): Record<string, unknown> {
  try {
    const gates: unknown = JSON.parse(readFileSync(join(projectDir, ".claude", "gates.json"), "utf-8"));
    return isRecord(gates) && isRecord(gates["commands"]) ? gates["commands"] : {};
  } catch {
    return {};
  }
}

export const boardExists = (projectDir: string): boolean => existsSync(join(projectDir, BOARD_DIR));

/** The first part of `rel` (`.agents`, `.agents/switchboard`, …, the file itself) that is a link, or null; a part that does not exist ends the look. */
function linkIn(projectDir: string, rel: string): string | null {
  const parts = rel.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const part = parts.slice(0, i).join("/");
    try {
      if (lstatSync(join(projectDir, part)).isSymbolicLink()) return part;
    } catch {
      return null;
    }
  }
  return null;
}

/** Writes the files whose path has no link in it; one line for each link that stopped a write. Returns the written paths. */
async function writeUnlinked(projectDir: string, files: GeneratedFile[], onlyChanged: boolean): Promise<string[]> {
  const written: string[] = [];
  const said = new Set<string>();
  for (const f of files) {
    const link = linkIn(projectDir, f.path);
    if (link !== null) {
      if (!said.has(link)) log.warn(`${link} is a link, so nothing was written through it; make it a real file or folder, then run update again`);
      said.add(link);
      continue;
    }
    const full = join(projectDir, f.path);
    if (onlyChanged && existsSync(full) && readFileSync(full, "utf-8") === f.content) continue;
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, f.content, "utf-8");
    written.push(f.path);
  }
  return written;
}

/** Writes the default when `.agents/switchboard/` is missing; returns the written paths, none when the folder is there. */
export async function installSwitchboard(projectDir: string): Promise<string[]> {
  if (boardExists(projectDir)) return [];
  return writeUnlinked(projectDir, defaultFiles(commandsOf(projectDir)), false);
}

/** The keys of the index, and what the default says of the file of each. */
const KEYS = [
  ["workflows", "a workflows file"],
  ["roles", "a roles file"],
  ["gates", "a gates file (plan after spec)"],
] as const;
type Key = (typeof KEYS)[number][0];

/** A file of JSON as an object; null when it is missing, cannot be parsed or is no object. Never throws. */
function readObject(path: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf-8"));
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/** What a line says of one entry of the default: `workflow "docs" (write→checks)`, `role "x" (opus)`, `gate "plan" (after spec)`. */
const DESCRIBE: Record<Key, (name: string, entry: unknown) => string> = {
  workflows: (name, e) => {
    const steps = isRecord(e) && Array.isArray(e["steps"]) ? e["steps"].flatMap((s) => (isRecord(s) && typeof s["step"] === "string" ? [s["step"]] : [])) : [];
    return `workflow "${name}" (${steps.join("→")})`;
  },
  roles: (name, e) => `role "${name}" (${isRecord(e) && typeof e["model"] === "string" ? e["model"] : "no model"})`,
  gates: (name, e) => `gate "${name}" (after ${isRecord(e) && Array.isArray(e["after"]) ? e["after"].join(", ") : "?"})`,
};

const ADD = "add it by hand if you want it";

/** The key `story` of the index has no entries to compare: only the key itself can be missing. */
const STORY_WHAT = "a story file (the key story, with the workflow story-end)";

/** The workflows that a default gate waits for. */
const afterOf = (entry: unknown): string[] =>
  isRecord(entry) && Array.isArray(entry["after"]) ? entry["after"].filter((n): n is string => typeof n === "string") : [];

/** The line for a default gate that the project lacks; it names the workflows the gate needs when the project has not all of them. */
function gateLine(name: string, entry: unknown, have: Set<string>): string {
  const needs = afterOf(entry).filter((n) => !have.has(n));
  if (needs.length === 0) return `switchboard: the default has ${DESCRIBE.gates(name, entry)}; yours has none — ${ADD}`;
  const list = needs.map((n) => `"${n}"`).join(", ");
  const plural = needs.length > 1;
  return `switchboard: the default has ${DESCRIBE.gates(name, entry)}; it needs ${plural ? "workflows" : "workflow"} ${list}, which yours ${plural ? "do" : "does"} not have (or under another name) — ${ADD}`;
}

/** The lines for the entries of one default file that the project's file of the same key lacks; `have` is the set of the workflows of the project. */
function missingEntries(projectDir: string, key: Key, file: string, have: Set<string> | null): string[] {
  if (!isPlainName(file)) return [];
  const mine = readObject(join(projectDir, BOARD_DIR, file));
  const theirs = readObject(join(defaultDir(), `${key}.json`));
  if (mine === null || theirs === null) return [];
  if (key === "gates" && have === null) return []; // the workflows of the project are not known: no gate line can be right
  return Object.entries(theirs)
    .filter(([name]) => name !== "$schema" && !Object.hasOwn(mine, name))
    .map(([name, entry]) =>
      key === "gates" && have !== null ? gateLine(name, entry, have) : `switchboard: the default has ${DESCRIBE[key](name, entry)}; yours has none — ${ADD}`,
    );
}

/** The names of the workflows in the project's workflows file, or null when it cannot be read. */
function workflowNames(projectDir: string, index: Record<string, unknown>): Set<string> | null {
  const file = index["workflows"];
  if (typeof file !== "string" || !isPlainName(file)) return null;
  const workflows = readObject(join(projectDir, BOARD_DIR, file));
  return workflows === null ? null : new Set(Object.keys(workflows));
}

/**
 * What the default has and the project's switchboard lacks, one line each: a file the index does not name, and a workflow, role or gate
 * that the project's file does not hold. A file that cannot be read or parsed gives no line. It writes nothing and never throws.
 */
export function unnamedLines(projectDir: string): string[] {
  try {
    const index = readObject(join(projectDir, BOARD_DIR, INDEX_FILE));
    if (index === null) return [];
    const old = oldNameMistake(index, join(projectDir, BOARD_DIR));
    if (old !== null) return [old];
    const have = workflowNames(projectDir, index);
    const lines = KEYS.flatMap(([key, what]) => {
      const file = index[key];
      if (typeof file !== "string") return [`switchboard: the default has ${what}; your ${INDEX_FILE} names none — ${ADD}`];
      return missingEntries(projectDir, key, file, have);
    });
    if (typeof index["story"] !== "string") lines.push(`switchboard: the default has ${STORY_WHAT}; your ${INDEX_FILE} names none — ${ADD}`);
    return lines.length === 0 ? [] : [...lines, `schema: ${BOARD_DIR}/${SCHEMA_DIR}/ — read it to see every field`];
  } catch {
    return [];
  }
}

/** The schema files of the package, as files of the project: `.agents/switchboard/schema/<name>.schema.json`. */
function schemaFiles(): GeneratedFile[] {
  return SCHEMA_NAMES.map((n) => ({
    path: `${BOARD_DIR}/${SCHEMA_DIR}/${n}.schema.json`,
    content: readFileSync(join(schemaDir(), `${n}.schema.json`), "utf-8"),
    action: "create",
  }));
}

/** Which schema files a write would add, and which it would change; the ones that are the same count as unchanged. A file behind a link counts in none. */
export function schemaPlan(projectDir: string): { created: string[]; changed: string[]; unchanged: number } {
  const plan = { created: [] as string[], changed: [] as string[], unchanged: 0 };
  for (const f of schemaFiles()) {
    if (linkIn(projectDir, f.path) !== null) continue;
    const full = join(projectDir, f.path);
    if (!existsSync(full)) plan.created.push(f.path);
    else if (readFileSync(full, "utf-8") !== f.content) plan.changed.push(f.path);
    else plan.unchanged++;
  }
  return plan;
}

/** Writes the schema files that are missing or differ, also into a folder that exists: they are package files, not the human's. Returns the written paths. */
export async function writeSchemas(projectDir: string): Promise<string[]> {
  return writeUnlinked(projectDir, schemaFiles(), true);
}

/** The names in the `run` lists of the steps of a workflows object, by workflow, in the order of first sight; the built-in names are left out. */
function runNames(workflows: Record<string, unknown>): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const [workflow, w] of Object.entries(workflows)) {
    for (const name of stepRuns(w)) {
      const list = by.get(name) ?? [];
      if (!list.includes(workflow)) by.set(name, [...list, workflow]);
    }
  }
  return by;
}

/** The names in the `run` lists of the steps of one workflow, the built-in names left out. */
function stepRuns(workflow: unknown): string[] {
  const steps = isRecord(workflow) && Array.isArray(workflow["steps"]) ? workflow["steps"].filter(isRecord) : [];
  return steps.flatMap((s) => (Array.isArray(s["run"]) ? s["run"] : [])).filter((n): n is string => typeof n === "string" && !isBuiltIn(n));
}

const quoted = (names: string[]): string => names.map((n) => `"${n}"`).join(", ");

/**
 * One line for each command of `.claude/gates.json` that is filled, that a default workflow runs, and that no workflow of the
 * project runs: the command, the workflows of the default that run it, and that the human adds it by hand. A command that was
 * empty at `init` is left out of the switchboard, and nothing puts it back. It writes nothing and never throws.
 */
export function laterCommandLines(projectDir: string): string[] {
  try {
    const index = readObject(join(projectDir, BOARD_DIR, INDEX_FILE));
    const file = index?.["workflows"];
    if (typeof file !== "string" || !isPlainName(file)) return [];
    const mine = readObject(join(projectDir, BOARD_DIR, file));
    const theirs = readObject(join(defaultDir(), "workflows.json"));
    if (mine === null || theirs === null) return [];
    const have = runNames(mine);
    const commands = commandsOf(projectDir);
    return [...runNames(theirs)].flatMap(([name, workflows]) => {
      if (!hasCommand(commands[name]) || have.has(name)) return [];
      const many = workflows.length > 1;
      return [
        `switchboard: the command "${name}" in gates.json is filled; the default ${many ? "workflows" : "workflow"} ${quoted(workflows)} ${many ? "run" : "runs"} it, and none of yours does — add "${name}" to the run list of a step in ${file} by hand`,
      ];
    });
  } catch {
    return [];
  }
}

/** Makes the empty folder `.agents/accepted/` (the sandbox closes a path only when it exists, on Linux); a link in the way is left alone. */
export async function ensureAcceptedDir(projectDir: string): Promise<void> {
  if (linkIn(projectDir, ACCEPTED_DIR) !== null) return;
  await mkdir(join(projectDir, ACCEPTED_DIR), { recursive: true });
}
