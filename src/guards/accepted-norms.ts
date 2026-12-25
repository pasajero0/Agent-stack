/**
 * The norms a human accepted: `.agents/accepted/norms.json`. `.claude/bin/health` measures the whole branch since the
 * merge-base, so a file that one task grew over its limit would stop every later task of the branch. A human who accepts
 * the norm (`agent-stack resume --accept-norm "<reason>"`) writes the measure here; the `norms` step then lets it pass on
 * this branch, while the value is not greater than the accepted one. Only the output of the script is read, never
 * `.claude/tmp/health.jsonl`, which a role can write.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { isRecord } from "../utils/is-record.js";
import { writeAtomic } from "../utils/write-atomic.js";
import { ACCEPTED_DIR } from "./acceptance-mark.js";

export const NORMS_FILE =`${ACCEPTED_DIR}/norms.json`;

/** One broken measure: its name, the file for a measure of files (`maxFileLines`), and the value now. */
export interface Measure {
  name: string;
  file?: string;
  value: number;
}

/** A measure that a human accepted, on a branch, with the reason. */
export interface AcceptedNorm extends Measure {
  branch: string;
  run: string;
  reason: string;
  time: string;
  /** `operator` when the operator accepted it; left out for a human. */
  by?: string;
}

const ROW = /^\s+(\S+)\s+(\d+)\s+limit\s+\S+\s+BROKEN(?:\s|$)/;
const OVER = /^\s*over limit: (.+?) base .*? now (\d+) limit \d+ broken\s*$/;
const OVER_BROKEN = /^\s*over limit: .* broken\s*$/;
const SLO = /^\s*SLO broken:(.*?)(?: — |$)/;
const FILES_MEASURE = "maxFileLines";

/** A path that names a file of the work tree, from its root. */
function isFileIn(dir: string, file: string): boolean {
  if (posix.isAbsolute(file) || posix.normalize(file).startsWith("..")) return false;
  try {
    return statSync(join(dir, file)).isFile();
  } catch {
    return false;
  }
}

/** A line `over limit: <file> base … now <n> limit … broken` is read only when ` base ` is in it once and the file is a file of the work tree. */
function fileMeasure(line: string, dir: string): Measure[] {
  const m = OVER.exec(line);
  if (m === null || line.split(" base ").length !== 2 || !isFileIn(dir, m[1] ?? "")) return [];
  return [{ name: FILES_MEASURE, file: m[1] ?? "", value: Number(m[2]) }];
}

/**
 * The broken measures that the script printed: the lines `BROKEN` and `over limit: … broken`, each line of the output. A name in
 * the line `SLO broken:` that no measure was read for is in `unread`: it is never accepted.
 */
export function parseBroken(output: string, dir: string): { measures: Measure[]; unread: string[] } {
  const lines = output.split("\n");
  const names = lines.flatMap((l) => (SLO.exec(l)?.[1] ?? "").split(/\s+/).filter((n) => n !== ""));
  const over = lines.filter((l) => OVER_BROKEN.test(l));
  const files = over.flatMap((l) => fileMeasure(l, dir));
  const rows = lines.flatMap((l) => {
    const m = ROW.exec(l);
    return m === null ? [] : [{ name: m[1] ?? "", value: Number(m[2]) }];
  });
  // A broken `maxFileLines` row is told by the files; one with no file line stays a measure with no file.
  const measures = [...files, ...rows.filter((r) => r.name !== FILES_MEASURE || over.length === 0)];
  const read = new Set(measures.map((m) => m.name));
  const partly = over.length > files.length;
  return { measures, unread: [...new Set([...names, ...(partly ? [FILES_MEASURE] : [])])].filter((n) => !read.has(n) || (partly && n === FILES_MEASURE)) };
}

const sameMeasure = (a: Measure, b: Measure): boolean => a.name === b.name && a.file === b.file;

function isNorm(v: unknown): v is AcceptedNorm {
  if (!isRecord(v)) return false;
  const texts = [v.name, v.branch, v.run, v.reason, v.time];
  return texts.every((t) => typeof t === "string") && Number.isInteger(v.value) && (v.file === undefined || typeof v.file === "string");
}

/** The accepted norms, or why the file cannot be used. A file that is not there accepts nothing, and is no problem. */
export function readAccepted(dir: string): { entries: AcceptedNorm[] } | { why: string } {
  const file = join(dir, NORMS_FILE);
  if (!existsSync(file)) return { entries: [] };
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return { why: `the accepted norms file ${NORMS_FILE} cannot be read: ${e instanceof Error ? e.message : String(e)}; it accepts nothing` };
  }
  const list = isRecord(data) ? data.accepted : undefined;
  if (!Array.isArray(list) || !list.every(isNorm)) return { why: `the accepted norms file ${NORMS_FILE} cannot be read: it has another shape; it accepts nothing` };
  return { entries: list };
}

/** Each measure with the entry that accepts it on `branch`, and the measures that no entry accepts. */
export function judge(measures: Measure[], entries: AcceptedNorm[], branch: string | null): { taken: { measure: Measure; norm: AcceptedNorm }[]; missing: Measure[] } {
  const taken: { measure: Measure; norm: AcceptedNorm }[] = [];
  const missing: Measure[] = [];
  for (const measure of measures) {
    const norm = entries.find((e) => e.branch === branch && sameMeasure(e, measure) && e.value >= measure.value);
    if (norm === undefined) missing.push(measure);
    else taken.push({ measure, norm });
  }
  return { taken, missing };
}

/** One text of a measure: `<name>[ <file>] is <value>`. */
export const measureText = (m: Measure): string => `${m.name}${m.file === undefined ? "" : ` ${m.file}`} is ${m.value}`;

/** The note of an accepted measure: the file, the value and the reason. */
export const acceptedNote = (m: Measure, n: AcceptedNorm): string =>
  `norm accepted by ${n.by === "operator" ? "the operator" : "a human"}: ${measureText(m)} (accepted at ${n.value} on ${n.branch}, run ${n.run}): ${n.reason}`;

/** Adds the measures to the file; an entry of the same measure on the same branch is replaced. Throws when the file cannot be read. */
export function addAccepted(dir: string, measures: Measure[], by: { branch: string; run: string; reason: string; by?: "operator" }): void {
  const read = readAccepted(dir);
  if ("why" in read) throw new Error(read.why);
  const time = new Date().toISOString();
  const added: AcceptedNorm[] = measures.map((m) => ({ ...m, ...by, time }));
  const kept = read.entries.filter((e) => !(e.branch === by.branch && measures.some((m) => sameMeasure(m, e))));
  writeAtomic(join(dir, NORMS_FILE), JSON.stringify({ version: 1, accepted: [...kept, ...added] }, null, 2) + "\n");
}
