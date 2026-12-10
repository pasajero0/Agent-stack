/** The load guard's fields of a run file (Q1): the `load` of a step entry and the `loadStop` of a gate:limit stop. */
import { bad, count, obj } from "./run-file-fields.js";
import type { LoadStop } from "../types/types.js";

/** A load average: a finite number of 0 or more. */
export function loadValue(v: unknown, f: string): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : bad(f);
}

export function loadStopOf(v: unknown): LoadStop {
  const o = obj(v, "loadStop");
  return {
    load: loadValue(o.load, "loadStop.load"),
    maxLoad: loadValue(o.maxLoad, "loadStop.maxLoad"),
    loadResume: loadValue(o.loadResume, "loadStop.loadResume"),
    waitedSec: count(o.waitedSec, "loadStop.waitedSec"),
  };
}
