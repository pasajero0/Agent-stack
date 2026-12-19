/**
 * What the default switchboard has and the project's lacks: the lines that `update` and `agent-stack switchboard` print to tell a
 * human what to add by hand. They read the files, write nothing and never throw.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasFilledText } from "../switchboard/command-check.js";
import { BOARD_DIR, INDEX_FILE, SCHEMA_DIR, isPlainName } from "../switchboard/index-file.js";
import { oldNameMistake } from "../switchboard/old-names.js";
import { defaultDir } from "../switchboard/shape.js";
import { isBuiltIn } from "../switchboard/words.js";
import { isRecord } from "../utils/is-record.js";
import { commandsOf } from "./project-commands.js";

const hasCommand = (value: unknown): boolean => hasFilledText([value].flat());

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

