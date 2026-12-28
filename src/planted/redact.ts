/** Redaction of what the measure prints and writes: no text of a base file, no absolute path (AC-14, answer A7). Pure. */

import type { BaseInput } from "./types.js";

/** The places a path may start at. `copyReal`, `tmpReal` are the same places after `realpath`. */
export interface Places {
  /** The folder of the clone, and the folder that holds the clone and the call records. */
  repo: string;
  repoReal: string;
  dir: string;
  dirReal: string;
  tmp: string;
  tmpReal: string;
  home: string;
}

const MASK = "[removed]";

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const trimEnd = (p: string): string => p.replace(/[\\/]+$/, "");

/** A single line of a base file is masked only when it has at least this many characters after trim. */
const MIN_LINE = 8;

/** Each whole text of a base file, and each of its lines of `MIN_LINE` characters or more; longest first. */
function textsOf(bases: Iterable<BaseInput>): string[] {
  const all = new Set<string>();
  for (const b of bases) {
    for (const t of [b.task, b.verify, b.report]) {
      if (t.trim() !== "") all.add(t);
      for (const line of t.split(/\r?\n/)) if (line.trim().length >= MIN_LINE) all.add(line);
    }
  }
  return [...all].sort((a, b) => b.length - a.length);
}

/** The fields of the results file that carry free text: a reason, a note. Other strings are built by the program. */
const FREE_KEYS: ReadonlySet<string> = new Set(["reason", "note"]);

/** `free` (the default): texts of a base and paths. `paths`: paths only, for a string the program builds itself. */
export type Redactor = (text: string, mode?: "free" | "paths") => string;

/** A path root that starts a path (not inside a longer name, so `/tmp` never matches in `.claude/tmp`) and ends at a folder boundary. */
function rootPattern(root: string, slash: boolean): RegExp {
  return new RegExp(`(?<![\\w.~/\\\\-])${escape(trimEnd(root))}${slash ? "[\\\\/]" : "(?![\\w.-])"}`, "g");
}

/**
 * The function that redacts one string. First the texts of the base files; then a path inside the clone is written relative to
 * it, a path inside the copy or under the temp folder becomes `<copy>`, a path under the home folder becomes `~`.
 */
export function makeRedactor(bases: Iterable<BaseInput>, places: Partial<Places>): Redactor {
  const texts = textsOf(bases);
  const rules: { pattern: RegExp; to: string }[] = [];
  const add = (roots: (string | undefined)[], slash: boolean, to: string): void => {
    for (const r of new Set(roots)) if (r !== undefined && trimEnd(r) !== "") rules.push({ pattern: rootPattern(r, slash), to });
  };
  // The clone first, so a path inside it is cut to its relative form before the folder that holds it is named.
  add([places.repo, places.repoReal], true, "");
  add([places.repo, places.repoReal, places.dir, places.dirReal, places.tmp, places.tmpReal], false, "<copy>");
  add([places.home], false, "~");
  return (text, mode = "free") => {
    let out = text;
    if (mode === "free") for (const t of texts) out = out.split(t).join(MASK);
    for (const r of rules) out = out.replace(r.pattern, r.to);
    return out;
  };
}

/**
 * The same redaction on each string inside a value (a record, a list), keeping its shape. A string under a free key
 * (`reason`, `note`) gets the texts of a base masked too; every other string gets the rule for paths only.
 */
export function redactDeep(value: unknown, redact: Redactor, key?: string): unknown {
  if (typeof value === "string") return redact(value, key !== undefined && FREE_KEYS.has(key) ? "free" : "paths");
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, redact, key));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v, redact, k)]));
  }
  return value;
}
