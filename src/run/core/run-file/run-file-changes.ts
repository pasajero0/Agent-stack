/**
 * Run file validation for a task's test change lists: `allowedChanges`, `pendingChanges`, `listedChanges` and
 * `passedChanges`. `run-file.ts` calls it and passes its own check, so a bad field names the same field as before.
 * It lives here because `run-file.ts` is over the 300-line limit (ADR 0012).
 */
import type { CycleRecord } from "../types/types.js";

type ChangeFields = Pick<CycleRecord, "allowedChanges" | "pendingChanges" | "listedChanges" | "passedChanges" | "conflictChanges">;

/** `strings` is the check of `run-file.ts`: it throws `Malformed` with the field name. */
export function changeFields(o: Record<string, unknown>, f: string, strings: (v: unknown, f: string) => string[]): ChangeFields {
  return {
    // A run file from before AC-66 has none.
    allowedChanges: o.allowedChanges === undefined ? [] : strings(o.allowedChanges, `${f}.allowedChanges`),
    pendingChanges: o.pendingChanges === undefined ? [] : strings(o.pendingChanges, `${f}.pendingChanges`),
    ...(o.listedChanges === undefined ? {} : { listedChanges: strings(o.listedChanges, `${f}.listedChanges`) }),
    ...(o.passedChanges === undefined ? {} : { passedChanges: strings(o.passedChanges, `${f}.passedChanges`) }),
    ...(o.conflictChanges === undefined ? {} : { conflictChanges: strings(o.conflictChanges, `${f}.conflictChanges`) }),
  };
}
