/**
 * The limit event of a step: sets the two run file fields that gate:limit reads. Pure; no context needed.
 */
import type { LimitReason, Next, RunFile } from "../types/types.js";
import type { StepEvent } from "./transitions.js";

/** Goes to gate:limit for `reason`; retry or raise there returns to `returnTo` (AC-31). */
export function toLimit(run: RunFile, reason: LimitReason, returnTo: Next): StepEvent {
  run.limitReason = reason;
  run.returnTo = returnTo;
  return { type: reason === "fuse" ? "fuse" : "limit" };
}
