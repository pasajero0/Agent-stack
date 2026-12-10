/**
 * Pure time helpers of a run: read a run file's `steps` and format seconds. No step machine here.
 * Spec: docs/specs/v04/SPEC.md, AC-81, run file `steps`.
 */
import type { RunFile, StepTime } from "../types/types.js";

export const isGate = (step: StepTime["step"]): boolean => step.startsWith("gate:");

/** Seconds between two ISO times; an open entry (`end` null) counts to `now`. */
export const seconds = (start: string, end: string | null, now: Date): number =>
  Math.max(0, Math.round(((end === null ? now.getTime() : Date.parse(end)) - Date.parse(start)) / 1000));

/** Work (steps that are not gates) and waiting (gates: the human's time), in seconds; an open entry counts to now. */
export function times(run: RunFile, now: Date = new Date()): { workSec: number; waitSec: number } {
  let workSec = 0;
  let waitSec = 0;
  for (const s of run.steps) {
    const d = seconds(s.start, s.end, now);
    if (isGate(s.step)) waitSec += d;
    else workSec += d;
  }
  return { workSec, waitSec };
}

export const clock = (sec: number): string => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
