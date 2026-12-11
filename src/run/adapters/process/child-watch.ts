/**
 * The watch of one spawned child (a Claude call or a check) and the cleanup after it (watch1); the cleanup of the
 * leftover processes of a driver killed with SIGKILL, at `--resume` (stop1 AC-5).
 */
import {
  cleanup,
  cleanupLine,
  cleanupOffLine,
  cleanupOn,
  cleanupRecord,
  deadDriverToken,
  turnCleanupOff,
  type CleanupResult,
  type CleanupWhen,
} from "./leftovers.js";
import { deadDriverSet, ownSet, startWatch, type ProcessWatch } from "./process-watch.js";
import { pidAlive } from "../../core/run-file/store.js";
import type { Ctx } from "../run/context.js";
import { registerWatch } from "./signals.js";

/** The watch the engine started for one spawned child of a call or a check (watch1). */
export interface ChildWatch {
  child: number;
  watch: ProcessWatch;
  /** Takes the watch out of the live watch registry; false when the driver's end path took it already (AC-8). */
  remove: () => boolean;
}

/** watch1 AC-15: a reading error turns cleanup off for this io: the line once, `run.cleanupOff`. The loop writes the run. */
function cleanupOffAfterError(ctx: Ctx, reason: string): void {
  if (turnCleanupOff(ctx.processes, reason)) ctx.out(cleanupOffLine(reason));
  ctx.run.cleanupOff = reason;
}

/**
 * watch1 AC-1: the watch of the spawned child `child`, or null when cleanup is off for `ctx.processes`. The own set
 * takes the child and what carries the own token `<run id>:<driver pid>`. AC-8: the watch goes into the live watch
 * registry, so the driver's end path finds it.
 */
export function watchChild(ctx: Ctx, child: number): ChildWatch | null {
  if (!cleanupOn(ctx.processes)) return null;
  const set = ownSet(child, `${ctx.run.id}:${process.pid}`);
  const watch = startWatch(ctx.processes, set, (reason) => cleanupOffAfterError(ctx, reason));
  const remove = registerWatch({ run: ctx.run, projectDir: ctx.projectDir, io: ctx.processes, watch, child });
  return { child, watch, remove };
}

/**
 * watch1 AC-5, AC-6: after the group kill, stops the watch (a reading in flight is added), then cleans up the own
 * set. A cleanup that counts adds its record to `run.cleanups` and prints its line through the output and
 * `progress.log`. A reading error (of the watch or of cleanup) turns cleanup off; what was counted stays recorded.
 * AC-8: the watch leaves the registry only after the stop, so a second signal during that wait still finds it; when
 * the end path took it already, it is cleaned up, and nothing more runs here.
 */
export async function cleanUpChild(ctx: Ctx, w: ChildWatch | null, when: CleanupWhen): Promise<void> {
  if (w === null) return;
  await w.watch.stop();
  if (!w.remove()) return;
  // AC-15: after a watch reading error no further reading goes through this io.
  if (!cleanupOn(ctx.processes)) return;
  report(ctx, cleanup(ctx.processes, w.watch.set, when, w.child));
}

/** A cleanup that counts: its record in `run.cleanups`, its line in the output and `progress.log`. An error turns cleanup off. */
function report(ctx: Ctx, result: CleanupResult): void {
  const record = cleanupRecord(result, ctx.run.next);
  if (record !== null) {
    (ctx.run.cleanups ??= []).push(record);
    const line = cleanupLine(record);
    ctx.out(line);
    ctx.progress.line(line);
  }
  if (result.error !== null) cleanupOffAfterError(ctx, result.error);
}

/**
 * stop1 AC-5: at `--resume`, after the mark check and before the first step, when cleanup is on. A driver of this run
 * killed with SIGKILL could not clean up; its calls and checks left leftover processes with its token
 * `<run id>:<dead pid>`. This kills them and their children, with when `resume`, and writes nothing itself: the
 * caller writes the run.
 */
export function cleanUpDeadDriver(ctx: Ctx): void {
  if (!cleanupOn(ctx.processes)) return;
  report(ctx, cleanup(ctx.processes, deadDriverSet(deadDriverToken(ctx.run.id, process.pid, pidAlive)), "resume"));
}
