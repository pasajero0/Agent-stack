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

/** Each text of a base file, and each of its non-empty lines, longest first. */
function textsOf(bases: Iterable<BaseInput>): string[] {
  const all = new Set<string>();
  for (const b of bases) {
    for (const t of [b.task, b.verify, b.report]) {
      if (t.trim() !== "") all.add(t);
      for (const line of t.split(/\r?\n/)) if (line.trim() !== "") all.add(line);
    }
  }
  return [...all].sort((a, b) => b.length - a.length);
}

/** A path root that starts a path (not inside a longer name, so `/tmp` never matches in `.claude/tmp`) and ends at a folder boundary. */
function rootPattern(root: string, slash: boolean): RegExp {
  return new RegExp(`(?<![\\w.~/\\\\-])${escape(trimEnd(root))}${slash ? "[\\\\/]" : "(?![\\w.-])"}`, "g");
}

/**
 * The function that redacts one string. First the texts of the base files; then a path inside the clone is written relative to
 * it, a path inside the copy or under the temp folder becomes `<copy>`, a path under the home folder becomes `~`.
 */
export function makeRedactor(bases: Iterable<BaseInput>, places: Partial<Places>): (text: string) => string {
  const texts = textsOf(bases);
  const rules: { pattern: RegExp; to: string }[] = [];
  const add = (roots: (string | undefined)[], slash: boolean, to: string): void => {
    for (const r of new Set(roots)) if (r !== undefined && trimEnd(r) !== "") rules.push({ pattern: rootPattern(r, slash), to });
  };
  // The clone first, so a path inside it is cut to its relative form before the folder that holds it is named.
  add([places.repo, places.repoReal], true, "");
  add([places.repo, places.repoReal, places.dir, places.dirReal, places.tmp, places.tmpReal], false, "<copy>");
  add([places.home], false, "~");
  return (text) => {
    let out = text;
    for (const t of texts) out = out.split(t).join(MASK);
    for (const r of rules) out = out.replace(r.pattern, r.to);
    return out;
  };
}

/** The same redaction on each string inside a value (a record, a list), keeping its shape. */
export function redactDeep(value: unknown, redact: (text: string) => string): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, redact));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v, redact)]));
  }
  return value;
}
