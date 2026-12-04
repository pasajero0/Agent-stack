/**
 * Package manifests for the frozen-test check (frozen.ts), and the text helpers of its change lines. Spec:
 * docs/specs/v04/SPEC.md, Term "Package manifest"; AC-66.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { existsOnRef, git } from "../git.js";
import { kindOf } from "./frozen-config.js";

/** The dependency entries of a package manifest, as key paths. */
const DEP_SECTIONS: readonly (readonly string[])[] = [
  ["dependencies"],
  ["devDependencies"],
  ["optionalDependencies"],
  ["peerDependencies"],
  ["overrides"],
  ["resolutions"],
  ["pnpm", "overrides"],
];

/** Check settings a package manifest can hold instead of a config file. */
const SETTINGS: readonly string[] = ["jest", "eslintConfig", "mocha", "ava"];

/** Longest manifest value shown in a change line; a longer one is cut and keyed by its hash. */
const SHOWN = 80;

export const isManifest = (path: string): boolean => basename(path) === "package.json";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text);
    return isRecord(v) ? v : null;
  } catch {
    return null;
  }
}

function section(o: Record<string, unknown>, path: readonly string[]): Record<string, unknown> {
  let cur: unknown = o;
  for (const k of path) cur = isRecord(cur) ? cur[k] : undefined;
  return isRecord(cur) ? cur : {};
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const hash7 = (s: string): string => createHash("sha1").update(s).digest("hex").slice(0, 7);

/**
 * Text for a change line that stays keyed by content (AC-66): a text that is cut, or that holds a control
 * character (a newline or an ANSI sequence could hide or fake a line), ends with its hash.
 */
function safe(s: string, max: number): string {
  // Control characters are what is replaced.
  const clean = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
  if (clean === s && s.length <= max) return s;
  return `${clean.slice(0, max)}… ${hash7(s)}`;
}

/** A manifest value for a change line. */
const shown = (v: unknown): string => safe(typeof v === "string" ? v : JSON.stringify(v), SHOWN);

/** A name or a path in a change line: never cut, but cleaned. */
export const named = (s: string): string => safe(s, Number.MAX_SAFE_INTEGER);

/**
 * What changed in one package manifest: base scripts changed or removed, dependency entries added or changed,
 * check settings added, changed or removed.
 */
export function manifestChanges(dir: string, base: string, path: string): string[] {
  const where = named(path);
  const nowText = kindOf(join(dir, path)) === "file" ? readFileSync(join(dir, path), "utf8") : "{}";
  const now = parseObject(nowText);
  if (now === null) return [`${where} is not valid JSON (now ${git(dir, ["hash-object", "--", path]).stdout.trim().slice(0, 7)})`];
  // A manifest the task adds compares with an empty one, so its dependencies are new.
  const before = (existsOnRef(dir, base, path) ? parseObject(git(dir, ["show", `${base}:${path}`]).stdout) : null) ?? {};
  const out: string[] = [];
  const was = section(before, ["scripts"]);
  const is = section(now, ["scripts"]);
  for (const [name, value] of Object.entries(was)) {
    if (!Object.hasOwn(is, name)) out.push(`deleted script ${named(name)} in ${where}`);
    else if (!same(is[name], value)) out.push(`changed script ${named(name)} in ${where} (now: ${shown(is[name])})`);
  }
  for (const key of DEP_SECTIONS) {
    const b = section(before, key);
    const n = section(now, key);
    for (const [name, value] of Object.entries(n)) {
      if (!Object.hasOwn(b, name)) out.push(`new dependency ${named(name)} in ${where} (${key.join(".")}: ${shown(value)})`);
      else if (!same(b[name], value)) out.push(`changed dependency ${named(name)} in ${where} (${key.join(".")}: ${shown(b[name])} → ${shown(value)})`);
    }
  }
  for (const key of SETTINGS) {
    const had = Object.hasOwn(before, key);
    const has = Object.hasOwn(now, key);
    if (had && !has) out.push(`deleted setting ${key} in ${where}`);
    else if (has && !same(before[key], now[key])) out.push(`changed setting ${key} in ${where} (now ${hash7(JSON.stringify(now[key]))})`);
  }
  return out;
}
