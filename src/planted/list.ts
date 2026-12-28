/** The planted list: the type of an entry, and the checks of a list that need no base file and no git. */

import { isRecord } from "../utils/is-record.js";

export const DEFECT_TYPES = ["condition", "boundary", "missing-check", "wrong-value", "error-path", "removed-call"] as const;
type DefectType = (typeof DEFECT_TYPES)[number];

/** One planted defect: `find` is replaced by `replace` in `file` at the commit of the base `base`. */
export interface PlantedEntry {
  id: string;
  type: DefectType;
  from: string;
  base: string;
  file: string;
  find: string;
  replace: string;
}

const FIELDS = ["id", "type", "from", "base", "file", "find", "replace"] as const;
const FROM_FORM = /^(?:defects\.md #\d+|hand)$/;
const FILE_FORM = /\.(?:ts|js|mjs)$/;

const isDefectType = (v: string): v is DefectType => DEFECT_TYPES.some((t) => t === v);

/** One line for each problem of `value`, as a planted list. An empty array means the list is valid. */
export function listProblems(value: unknown): string[] {
  if (!Array.isArray(value)) return ["the planted list is not a list"];
  const seen = new Set<string>();
  return value.flatMap((entry: unknown, i) => entryProblems(entry, i, seen));
}

/** The problems of one entry; `seen` holds the ids of the entries before it, and gets this id. */
function entryProblems(entry: unknown, i: number, seen: Set<string>): string[] {
  if (!isRecord(entry)) return [`entry #${i + 1}: not an object`];
  const label = typeof entry["id"] === "string" && entry["id"] !== "" ? `entry ${entry["id"]}` : `entry #${i + 1}`;
  const bad = FIELDS.filter((f) => typeof entry[f] !== "string" || entry[f] === "");
  if (bad.length > 0) return [`${label}: missing, empty or not a string: ${bad.join(", ")}`];
  const s = (k: (typeof FIELDS)[number]): string => String(entry[k]);
  const problems: string[] = [];
  if (!isDefectType(s("type"))) problems.push(`${label}: unknown type`);
  if (seen.has(s("id"))) problems.push(`${label}: the id is used twice`);
  seen.add(s("id"));
  if (!FROM_FORM.test(s("from"))) problems.push(`${label}: from must be "defects.md #<n>" or "hand"`);
  if (!FILE_FORM.test(s("file"))) problems.push(`${label}: file must be a .ts, .js or .mjs file`);
  return problems;
}
