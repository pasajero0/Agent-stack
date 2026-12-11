/**
 * Run file validation for the fields that gate:measure writes: `measures` and `greenRuns`. It also reads the deprecated
 * `greenTree` and `greenTestCmd` (K5: no longer written), so an old run file still loads.
 * `run-file.ts` calls it and passes its own checks, so a bad field names the same field as before.
 * It lives here because `run-file.ts` is over the 300-line limit (ADR 0012).
 */
import { isRecord } from "../../../utils/is-record.js";
import type { GreenRun, Measures, RunFile } from "../types/types.js";

/** The checks `run-file.ts` passes in; each one throws `Malformed` with the field name. */
export interface MeasureChecks {
  bad: (field: string) => never;
  gitId: (v: unknown, f: string) => string;
  measures: (v: unknown) => Measures;
}

type MeasureFields = Pick<RunFile, "measures" | "greenTree" | "greenTestCmd" | "greenRuns" | "fullGreenCommit" | "fullGreenCmd" | "fullRed">;

export function measureFields(o: Record<string, unknown>, c: MeasureChecks): MeasureFields {
  return {
    // measure2: a run file from before this stage has none.
    ...(o.measures === undefined ? {} : { measures: c.measures(o.measures) }),
    // @deprecated greenTree and greenTestCmd: no longer written; an old run file may still hold them.
    ...(o.greenTree === undefined ? {} : { greenTree: c.gitId(o.greenTree, "greenTree") }),
    ...(o.greenTestCmd === undefined ? {} : { greenTestCmd: nonEmpty(o.greenTestCmd, "greenTestCmd", c) }),
    ...(o.greenRuns === undefined ? {} : { greenRuns: greenRuns(o.greenRuns, c) }),
    ...(o.fullGreenCommit === undefined ? {} : { fullGreenCommit: c.gitId(o.fullGreenCommit, "fullGreenCommit") }),
    ...(o.fullGreenCmd === undefined ? {} : { fullGreenCmd: nonEmpty(o.fullGreenCmd, "fullGreenCmd", c) }),
    ...(o.fullRed === undefined ? {} : { fullRed: fullRed(o.fullRed, c) }),
  };
}

function fullRed(v: unknown, c: MeasureChecks): { cmd: string; files: string[] } {
  if (!isRecord(v) || !Array.isArray(v.files) || !v.files.every((f) => typeof f === "string" && f !== "")) return c.bad("fullRed");
  return { cmd: nonEmpty(v.cmd, "fullRed.cmd", c), files: v.files as string[] };
}

function nonEmpty(v: unknown, field: string, c: MeasureChecks): string {
  return typeof v === "string" && v !== "" ? v : c.bad(field);
}

function greenRuns(v: unknown, c: MeasureChecks): GreenRun[] {
  if (!Array.isArray(v)) return c.bad("greenRuns");
  return v.map((x, i): GreenRun => {
    const g = `greenRuns[${i}]`;
    if (!isRecord(x)) return c.bad(g);
    const cmd = x.cmd;
    const tree = c.gitId(x.tree, `${g}.tree`);
    return { tree, cmd: typeof cmd === "string" && cmd !== "" ? cmd : c.bad(`${g}.cmd`) };
  });
}
