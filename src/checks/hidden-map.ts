/** The pure part of the hidden check: the criteria of a spec, the map of check files to criteria, the outcome of a file, the group of a criterion and the counts of the count line. */
import { basename } from "node:path";
import { specAcIds } from "./spec-ids.js";

/** How one check file ended: its exit code, or the time limit, or a signal. */
export type FileEnd = number | "time limit" | "signal";

type FileOutcome = "passed" | "red" | "did not start";

/** The group of a criterion that has a check file, on the result. */
type Group = FileOutcome | "set aside";

export interface Criterion {
  id: string;
  /** The rest of its line after `**AC-<n>:**`. */
  text: string;
}

/** The criteria of a spec text, in order, with their texts. */
export function criteriaOf(specMd: string): Criterion[] {
  return specAcIds(specMd).map((id) => {
    const line = specMd.split("\n").find((l) => new RegExp(`^\\s*[-*]\\s*\\*\\*${id}:\\*\\*`).test(l)) ?? "";
    return { id, text: line.replace(/^\s*[-*]\s*\*\*AC-\d+:\*\*\s*/, "").trim() };
  });
}

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The ids of the spec that the base name of a file holds as a whole word (`AC-3` is in `hidden1-AC-3.test.ts`, not `AC-30`). */
function idsOfFile(file: string, ids: string[]): string[] {
  const name = basename(file);
  return ids.filter((id) => new RegExp(`(?<![A-Za-z0-9])${escaped(id)}(?![A-Za-z0-9])`).test(name));
}

/** The files that map to at least one criterion, each with its ids. A file that maps to none is a helper. */
export function mapFiles(files: string[], ids: string[]): { file: string; ids: string[] }[] {
  return files.map((file) => ({ file, ids: idsOfFile(file, ids) })).filter((m) => m.ids.length > 0);
}

/** 0 passed, 1 red; another end did not start, unless the file ended with 0 or 1 in the base copy: then the new code broke it, and it is red. */
function outcomeOf(end: FileEnd, base: FileEnd | undefined): FileOutcome {
  if (end === 0) return "passed";
  if (end === 1) return "red";
  return base === 0 || base === 1 ? "red" : "did not start";
}

/** The worst outcome decides: red, then did not start, then passed. */
function worst(outcomes: FileOutcome[]): FileOutcome {
  return outcomes.includes("red") ? "red" : outcomes.includes("did not start") ? "did not start" : "passed";
}

interface Row {
  id: string;
  text: string;
  /** Null: no check file for the criterion. */
  group: Group | null;
  /** How the first file that did not start ended; set only for the group `did not start`, and for a set-aside criterion that did not start. */
  notStarted?: FileEnd;
  /** All files of the criterion exit 0 in the base copy. */
  greenBefore: boolean;
}

export interface Counts {
  passed: number;
  red: number;
  setAside: number;
  didNotStart: number;
  notChecked: number;
  greenBefore: number;
  /** passed + red + set aside + did not start. */
  checked: number;
}

export interface Judged {
  rows: Row[];
  counts: Counts;
}

export interface JudgeInput {
  criteria: Criterion[];
  /** Each mapped file with its ids. */
  files: { file: string; ids: string[] }[];
  /** The end of each file on the result. */
  ends: Record<string, FileEnd>;
  /** The end of each file in the base copy. */
  base: Record<string, FileEnd>;
  /** The ids that are set aside (entries for this store). */
  setAside: ReadonlySet<string>;
}

function rowOf(c: Criterion, input: JudgeInput): Row {
  const mine = input.files.filter((f) => f.ids.includes(c.id)).map((f) => f.file);
  if (mine.length === 0) return { ...c, group: null, greenBefore: false };
  const outcomes = mine.map((f) => outcomeOf(input.ends[f] ?? "signal", input.base[f]));
  const greenBefore = mine.every((f) => input.base[f] === 0);
  const decided = worst(outcomes);
  const first = mine.find((f, i) => outcomes[i] === "did not start");
  const notStarted = decided === "did not start" && first !== undefined ? { notStarted: input.ends[first] ?? "signal" } : {};
  return { ...c, group: input.setAside.has(c.id) ? "set aside" : decided, greenBefore, ...notStarted };
}

/** The group of each criterion and the counts of the count line. */
export function judge(input: JudgeInput): Judged {
  const rows = input.criteria.map((c) => rowOf(c, input));
  const n = (g: Group | null): number => rows.filter((r) => r.group === g).length;
  const counts = {
    passed: n("passed"),
    red: n("red"),
    setAside: n("set aside"),
    didNotStart: n("did not start"),
    notChecked: n(null),
    greenBefore: rows.filter((r) => r.group !== null && r.greenBefore).length,
    checked: 0,
  };
  counts.checked = counts.passed + counts.red + counts.setAside + counts.didNotStart;
  return { rows, counts };
}
