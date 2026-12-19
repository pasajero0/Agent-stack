/** The index of the switchboard, `switchboard.json`: which files the switchboard is made of, and the checks of its paths. */
import { lstatSync, readdirSync, statSync } from "node:fs";
import { isAbsolute, join, normalize } from "node:path";
import { shapeMistakes } from "./shape.js";

export const BOARD_DIR = ".agents/switchboard";
export const INDEX_FILE = "switchboard.json";
/** The folder of the schema files that `generate`, `init` and `update` write: the package owns it, the index does not name its files, and the check skips it. */
export const SCHEMA_DIR = "schema";

/** True when a path of the index is plain: not absolute, and with no `..`. */
export function isPlainName(name: string): boolean {
  return !isAbsolute(name) && !name.split(/[\\/]/).includes("..");
}

/** The files of the index, as paths inside the switchboard folder. */
export interface Files {
  workflows: string;
  roles: string;
  /** The file of the gates; absent when the index has no `gates` key: then no workflow waits for a human. */
  gates?: string;
  /** The file of the story settings; absent when the index has no `story` key: then the runner has no story. */
  story?: string;
}

const KEYS = ["workflows", "roles", "gates", "story"] as const;
type Key = (typeof KEYS)[number];

/** What a missing index tells: the two keys to write. */
export const MISSING_INDEX = `${INDEX_FILE}: the file is missing; write ${BOARD_DIR}/${INDEX_FILE} with {"workflows": "./workflows.json", "roles": "./roles.json"}`;

const say = (text: string): string => `${INDEX_FILE}: ${text}`;

interface Listed {
  files: Set<string>;
  mistakes: string[];
}

/** The folder listed once: each file by its exact name, sub-folders too. A link, and a name that starts with a dot, are not followed. */
function list(root: string, rel: string, out: Listed): void {
  for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
    const path = rel === "" ? e.name : `${rel}/${e.name}`;
    if (e.name.startsWith(".")) continue;
    if (rel === "" && e.name === SCHEMA_DIR && e.isDirectory()) continue; // the schemas of the package, not a file of the switchboard
    if (e.isSymbolicLink()) out.mistakes.push(say(`"${path}" is a link; put the file itself here`));
    else if (e.isDirectory()) list(root, path, out);
    else out.files.add(path);
  }
}

/** One mistake when the folder, or `.agents`, is a link: nothing in it can be trusted. */
function linkMistake(dir: string): string | null {
  const link = [".agents", BOARD_DIR].find((p) => lstatSync(join(dir, p)).isSymbolicLink());
  return link === undefined ? null : say(`${link} is a link; make it a real folder`);
}

/** The path of a key made plain, or why it is not allowed. */
function pathOf(key: string, name: string, listed: Set<string>): { rel: string } | { why: string } {
  if (!isPlainName(name)) {
    return { why: say(`${key}: "${name}" is not allowed; write the path without ".." and not absolute`) };
  }
  const rel = normalize(name);
  if (rel.split(/[\\/]/)[0] === SCHEMA_DIR) return { why: say(`${key}: "${name}" is in ${SCHEMA_DIR}/; ${SCHEMA_DIR}/ is the package's folder; put the file elsewhere`) };
  if (rel === INDEX_FILE) return { why: say(`${key}: names ${INDEX_FILE} itself; name another file`) };
  if (!listed.has(rel)) return { why: say(`${key}: "${name}" does not exist; write the file, or change the path`) };
  return { rel };
}

/** The mistakes of the files of the index, given the listing; the files when each key is usable. */
function checkFiles(dir: string, given: Partial<Record<Key, string>>, listed: Listed): { files: Files | null; mistakes: string[] } {
  // `workflows` and `roles` are required by the shape; `gates` and `story` are named only when the index has the key.
  const found = KEYS.flatMap((k) => (given[k] === undefined ? [] : [{ key: k, path: pathOf(k, given[k], listed.files) }]));
  const mistakes = found.flatMap((f) => ("why" in f.path ? [f.path.why] : []));
  if (mistakes.length > 0) return { files: null, mistakes };
  const named = found.map((f) => ({ key: f.key, rel: "rel" in f.path ? f.path.rel : "" }));
  named.forEach((a, i) => {
    for (const b of named.slice(i + 1)) if (a.rel === b.rel) mistakes.push(say(`${a.key} and ${b.key} name the same file "${a.rel}"; each key needs its own file`));
  });
  for (const { rel } of named) if (statSync(join(dir, BOARD_DIR, rel)).nlink > 1) mistakes.push(say(`"${rel}" has more than one hard link; keep one name for it`));
  const rels = named.map((n) => n.rel);
  const lone = [...listed.files].filter((f) => f !== INDEX_FILE && !rels.includes(f)).sort();
  mistakes.push(...lone.map((f) => say(`"${f}" lies in the folder and the index does not name it; name it, or move it away`)));
  const relOf = (key: Key): string | undefined => named.find((n) => n.key === key)?.rel;
  const [gates, story] = [relOf("gates"), relOf("story")];
  const optional = { ...(gates === undefined ? {} : { gates }), ...(story === undefined ? {} : { story }) };
  return { files: { workflows: relOf("workflows") ?? "", roles: relOf("roles") ?? "", ...optional }, mistakes };
}

/** The paths of a valid index; every mistake goes to `mistakes`, and null means the files cannot be read. */
export function filesOf(dir: string, value: unknown, mistakes: string[]): Files | null {
  const shape = shapeMistakes("switchboard", INDEX_FILE, value);
  if (shape.length > 0) {
    mistakes.push(...shape);
    return null;
  }
  try {
    const linked = linkMistake(dir);
    if (linked !== null) {
      mistakes.push(linked);
      return null;
    }
    const listed: Listed = { files: new Set(), mistakes: [] };
    list(join(dir, BOARD_DIR), "", listed);
    mistakes.push(...listed.mistakes);
    if (!listed.files.has(INDEX_FILE)) {
      mistakes.push(say(`the index must be named exactly ${INDEX_FILE}`));
      return null;
    }
    const checked = checkFiles(dir, value as Partial<Record<Key, string>>, listed);
    mistakes.push(...checked.mistakes);
    return checked.files;
  } catch (e) {
    mistakes.push(say(`the folder cannot be read (${e instanceof Error ? e.message : String(e)}); fix its rights`));
    return null;
  }
}
