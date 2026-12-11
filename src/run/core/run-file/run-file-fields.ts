/**
 * The field checks the run file validation is built from: each returns the typed value or throws `Malformed` with the
 * field name. `run-file.ts` checks the file, `run-file-records.ts` its records.
 */
import { isRecord } from "../../../utils/is-record.js";
import { STEP_KINDS, TASK_STEPS, type StepKind, type TaskStep } from "../config/lists.js";
import type { LimitReason, Next } from "../types/types.js";

/** Thrown by `toRunFile`; the message is the first bad field. */
export class Malformed extends Error {}
export const bad = (field: string): never => {
  throw new Malformed(field);
};

export type Obj = Record<string, unknown>;

export const LIMITS: readonly LimitReason[] = ["attempts", "blocked", "review-loop", "fuse", "decision", "test-conflict", "tests-changed", "refused-command", "network", "load"];
const TASK_NEXT = new RegExp(`^(${TASK_STEPS.join("|")}):([A-Za-z0-9._-]+)$`);
const isFixedNext = (k: StepKind): k is Exclude<StepKind, TaskStep> => !TASK_STEPS.some((t) => t === k);
const FIXED_NEXT = STEP_KINDS.filter(isFixedNext);

export function oneOf<T extends string>(values: readonly T[], v: unknown, f: string): T {
  const hit = values.find((x) => x === v);
  return hit === undefined ? bad(f) : hit;
}

export function next(v: unknown, f: string): Next {
  const fixed = FIXED_NEXT.find((x) => x === v);
  if (fixed !== undefined) return fixed;
  const m = typeof v === "string" ? TASK_NEXT.exec(v) : null;
  if (!m) return bad(f);
  const id = m[2] ?? "";
  switch (m[1]) {
    case "implement":
      return `implement:${id}`;
    case "checks":
      return `checks:${id}`;
    case "review":
      return `review:${id}`;
    case "related":
      return `related:${id}`;
    default:
      return `commit:${id}`;
  }
}

export const str = (v: unknown, f: string): string => (typeof v === "string" ? v : bad(f));
export const strOrNull = (v: unknown, f: string): string | null => (v === null ? null : str(v, f));
export const bool = (v: unknown, f: string): boolean => (typeof v === "boolean" ? v : bad(f));
export const int = (v: unknown, f: string): number => (typeof v === "number" && Number.isInteger(v) ? v : bad(f));
export const count = (v: unknown, f: string): number => {
  const n = int(v, f);
  return n >= 0 ? n : bad(f);
};
export const obj = (v: unknown, f: string): Obj => (isRecord(v) ? v : bad(f));
export const arr = <T>(v: unknown, f: string, item: (x: unknown, f: string) => T): T[] =>
  Array.isArray(v) ? v.map((x, i) => item(x, `${f}[${i}]`)) : bad(f);
/** For arrays of scalars the message names the array, not the index. */
export const strings = (v: unknown, f: string): string[] => arr(v, f, (x) => str(x, f));

export function isoTime(v: unknown, f: string): string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v)) ? v : bad(f);
}

export function nonEmpty(v: unknown, f: string): string {
  return typeof v === "string" && v !== "" ? v : bad(f);
}

/** A git object id (sha-1 or sha-256): it goes to git as an argument, so nothing else may pass (AC-87). */
export function gitId(v: unknown, f: string): string {
  return typeof v === "string" && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(v) ? v : bad(f);
}
