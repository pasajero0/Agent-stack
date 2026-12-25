/** The one reader of the journal of one run: its lines that are JSON objects, in their order, and the number of lines it could not read. */
import { readFileSync } from "node:fs";
import { isRecord } from "../utils/is-record.js";

export interface JournalRead {
  lines: Record<string, unknown>[];
  /** The number of non-empty lines that are no JSON object. */
  bad: number;
}

/** Reads the file; a file that cannot be read throws, and the caller says so. */
export function readJournal(file: string): JournalRead {
  const text = readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");
  const lines: Record<string, unknown>[] = [];
  let bad = 0;
  for (const l of text) {
    try {
      const v: unknown = JSON.parse(l);
      if (isRecord(v)) lines.push(v);
      else bad++;
    } catch {
      bad++;
    }
  }
  return { lines, bad };
}
