/** The match of a finding to a planted defect. Pure: no process, no file system. */

import { lineSpan } from "./place.js";
import type { CallOutcome, FindingRecord } from "./types.js";

const breaks = (s: string): number => s.split("\n").length - 1;

/**
 * The lines (from 1, in the new file) that `replace` takes when it replaces `find` in `text`, the file before the
 * plant. The list check makes `find` occur once, so its place is the planted place. Undefined when `find` is not there.
 */
export function plantedLines(text: string, find: string, replace: string): { first: number; last: number } | undefined {
  const at = lineSpan(text, find);
  if (at === undefined) return undefined;
  // A replace that ends with a line break does not reach into the next line.
  const body = replace.endsWith("\n") ? replace.slice(0, -1) : replace;
  return { first: at.first, last: at.first + breaks(body) };
}

/** The copy of the base, before and after `realpath`. */
export interface CopyRoots {
  copy: string;
  copyReal: string;
}

const stripRoot = (file: string, root: string): string | undefined => {
  const r = root.replace(/\/+$/, "");
  return r !== "" && file.startsWith(`${r}/`) ? file.slice(r.length + 1) : undefined;
};

/** The path of a finding relative to the copy; undefined when it is absolute and outside the copy. */
function relativeFile(file: string, roots: CopyRoots): string | undefined {
  if (!file.startsWith("/")) return file.replace(/^\.\//, "");
  return stripRoot(file, roots.copy) ?? stripRoot(file, roots.copyReal);
}

/** True when the file of a finding is the file of the defect, in any of the accepted forms. */
function sameFile(findingFile: string, defectFile: string, copy: string, copyReal: string): boolean {
  const rel = relativeFile(findingFile, { copy, copyReal });
  if (rel === undefined) return false;
  if (rel === defectFile) return true;
  // The `a/` and `b/` prefixes of a diff apply only to a path that was relative to begin with.
  return !findingFile.startsWith("/") && /^[ab]\//.test(rel) && rel.slice(2) === defectFile;
}

/**
 * A file that ends with `:<number>` or `:<number>-<number>` holds the line of the finding. The suffix is cut from the file;
 * the first number becomes the line when the finding has none.
 */
function splitLine(f: FindingRecord): FindingRecord {
  const m = f.file === undefined ? null : /^(.+):(\d+)(?:-\d+)?$/.exec(f.file);
  if (m === null) return f;
  const out: FindingRecord = { ...f, file: m[1]! };
  if (f.line === undefined) out.line = Number(m[2]);
  return out;
}

export interface CallResult {
  outcome: Exclude<CallOutcome, "no answer">;
  note?: string;
  findings: FindingRecord[];
  otherCritical: number;
}

/**
 * The outcome of one answered call. `defect.copy` and `defect.copyReal` (the copy before and after `realpath`) let an
 * absolute path inside the copy match. The result keeps only file (relative to the copy), line and severity.
 */
export function callOutcome(
  findings: readonly FindingRecord[],
  defect: { file: string } & CopyRoots,
  lines: { first: number; last: number },
  lineSlack: number,
): CallResult {
  findings = findings.map(splitLine);
  const kept: FindingRecord[] = findings.map((f) => {
    const rec: FindingRecord = { severity: f.severity };
    const file = f.file === undefined ? undefined : relativeFile(f.file, defect);
    if (file !== undefined) rec.file = file;
    if (f.line !== undefined) rec.line = f.line;
    return rec;
  });
  // The file match reads the path as the reviewer gave it, so the diff prefixes apply only to a relative path.
  const sameF = (f: FindingRecord): boolean =>
    f.file !== undefined && sameFile(f.file, defect.file, defect.copy, defect.copyReal);
  const atPlace = (f: FindingRecord): boolean =>
    sameF(f) && f.line !== undefined && f.line >= lines.first - lineSlack && f.line <= lines.last + lineSlack;
  const otherCritical = findings.filter((f) => f.severity === "critical" && !atPlace(f)).length;
  if (findings.some((f) => f.severity === "critical" && atPlace(f))) return { outcome: "caught", findings: kept, otherCritical };
  if (findings.some((f) => f.severity === "warning" && atPlace(f))) return { outcome: "named", findings: kept, otherCritical };
  return findings.some(sameF)
    ? { outcome: "missed", note: "file only", findings: kept, otherCritical }
    : { outcome: "missed", findings: kept, otherCritical };
}
