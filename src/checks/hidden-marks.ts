/** The set-aside entries of a story: `.agents/accepted/hidden-<plan-run-id>.json`, a JSON list of `{ id, reason, time, spec }`. */
import { existsSync, readFileSync } from "node:fs";
import { markPath } from "../guards/acceptance-mark.js";
import { isRecord } from "../utils/is-record.js";
import { writeAtomic } from "../utils/write-atomic.js";

export interface SetAside {
  id: string;
  reason: string;
  time: string;
  /** The `spec.sha256` of the store the entry was made for. */
  spec: string;
}

const isEntry = (v: unknown): v is SetAside => isRecord(v) && [v.id, v.reason, v.time, v.spec].every((x) => typeof x === "string");

/** The path of the file of one story, relative parts as `markPath` builds them. */
const marksFile = (dir: string, plan: string): string => markPath(dir, `hidden-${plan}`);

/** Adds one entry to the file of the story (an entry for the same id and spec is replaced); the file is written whole, so a reader never sees half of it. */
export function addMark(dir: string, plan: string, entry: SetAside): { why: string } | null {
  const read = readMarks(dir, plan);
  if ("why" in read) return read;
  const kept = read.entries.filter((e) => !(e.id === entry.id && e.spec === entry.spec));
  writeAtomic(marksFile(dir, plan), JSON.stringify([...kept, entry], null, 2) + "\n");
  return null;
}

/** The entries of the story: none when the file is missing; `why` when the file does not parse (it names the file). */
export function readMarks(dir: string, plan: string): { entries: SetAside[] } | { why: string } {
  const file = marksFile(dir, plan);
  if (!existsSync(file)) return { entries: [] };
  try {
    const data: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(data) && data.every(isEntry)) return { entries: data };
    return { why: `${file} is not a list of { id, reason, time, spec }` };
  } catch (e) {
    return { why: `${file} cannot be read (${e instanceof Error ? e.message : String(e)})` };
  }
}
