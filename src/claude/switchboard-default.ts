/**
 * The default switchboard: the files of `templates/switchboard/default/` that `generate` and `init` write to `.agents/switchboard/`
 * of a project, and that `update` writes when the folder is missing. The switchboard is the human's: a folder that exists is never
 * written into, except `schema/`. The package owns `schema/` and rewrites its files on every `generate`, `init` and `update`.
 */
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BOARD_DIR, SCHEMA_DIR } from "../switchboard/index-file.js";
import { hasFilledText } from "../switchboard/command-check.js";
import { defaultDir, SCHEMA_NAMES, schemaDir } from "../switchboard/shape.js";
import { commandsOf } from "./project-commands.js";
import { ACCEPTED_DIR } from "../guards/acceptance-mark.js";
import { isBuiltIn } from "../switchboard/words.js";
import { isRecord } from "../utils/is-record.js";
import { log } from "../utils/logger.js";
import type { GeneratedFile } from "./types.js";

// What tells a human what is missing, and the commands of the project, live in files of their own; the callers keep their import here.

type Step = Record<string, unknown>;

/** A command of gates.json counts when it is a text, or a list with a text, that is not blank. */
const hasCommand = (value: unknown): boolean => hasFilledText([value].flat());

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

/** Makes the empty folder `.agents/accepted/` (the sandbox closes a path only when it exists, on Linux); a link in the way is left alone. */
export async function ensureAcceptedDir(projectDir: string): Promise<void> {
  if (linkIn(projectDir, ACCEPTED_DIR) !== null) return;
  await mkdir(join(projectDir, ACCEPTED_DIR), { recursive: true });
}
