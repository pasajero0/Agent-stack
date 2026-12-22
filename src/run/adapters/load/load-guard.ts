/**
 * The load guard of the driver (Q1), in layers: (1) the sensor reads the 1-minute load average before each step and
 * once a minute while a check runs, and writes it to progress.log and the step's entry; (2) the light prints one
 * warning line above `run.loadWarn`; (3) the load pause, before a step above `run.maxLoad`, cleans up the run's own
 * processes and waits until the load is below `run.loadResume`, and after `holdMs` stops at gate:limit `load`.
 * Nothing here reads the load on a platform that has none (the source returns null).
 */
import { cleanup, cleanupLine, cleanupOn, cleanupRecord } from "../process/leftovers.js";
import { loadText, realLoad, type LoadIo } from "../../../adapters/load/load-source.js";
import { ownSet } from "../process/process-watch.js";
import { Interrupted, type Ctx } from "../run/context.js";
import { toLimit } from "../../core/rules/to-limit.js";
import type { StepEvent, StepKind } from "../../core/rules/transitions.js";

/** The steps before which the load pause may stop the run: each has a `limit` row in the transition table. */
const PAUSED: readonly StepKind[] = ["base-check", "implement", "checks", "review", "related", "commit", "spec", "plan"];

const io = (ctx: Ctx): LoadIo => ctx.load ?? realLoad();

function say(ctx: Ctx, line: string): void {
  ctx.out(line);
  ctx.progress.line(line);
}

/** Layers 1 and 2: one reading, recorded and judged. Returns it, or null when the platform has no load. */
export function senseLoad(ctx: Ctx): number | null {
  const n = io(ctx).read();
  if (n === null) return null;
  const entry = ctx.run.steps.at(-1);
  if (entry !== undefined) entry.load = Math.max(entry.load ?? 0, Math.round(n * 100) / 100);
  ctx.progress.line(`   load ${loadText(n)}`);
  if (n > ctx.cfg.loadWarn) say(ctx, `   warning: load ${loadText(n)} is above run.loadWarn ${ctx.cfg.loadWarn}`);
  return n;
}

/** The sensor once a minute while a check runs; the returned function stops it, and the caller calls it in every way the check ends. */
export function senseWhile(ctx: Ctx): () => void {
  const timer = setInterval(() => senseLoad(ctx), io(ctx).minuteMs);
  timer.unref();
  return () => clearInterval(timer);
}

/** Kills what is left of this run's own processes (the ones that carry this driver's mark); records and prints it. */
function cleanOwn(ctx: Ctx): void {
  if (!cleanupOn(ctx.processes)) return;
  const set = ownSet(-1, `${ctx.run.id}:${process.pid}`);
  const result = cleanup(ctx.processes, set, "load");
  const record = cleanupRecord(result, ctx.run.next);
  if (record === null) return;
  (ctx.run.cleanups ??= []).push(record);
  say(ctx, cleanupLine(record));
}

/**
 * The wait of the load pause: cleans up the run's own processes, then reads every `pollMs` until the load is below
 * `loadResume`, for `holdMs` at most. `load` is null when it fell, else the last reading.
 */
async function waitForResume(ctx: Ctx, from: number): Promise<{ load: number | null; waitedMs: number }> {
  cleanOwn(ctx);
  const { loadResume } = ctx.cfg;
  const source = io(ctx);
  let n = from;
  let waitedMs = 0;
  while (waitedMs < source.holdMs) {
    await source.sleep(source.pollMs, ctx.signal);
    if (ctx.signal.aborted) throw new Interrupted();
    waitedMs += source.pollMs;
    const next = senseLoad(ctx);
    if (next === null || next < loadResume) {
      say(ctx, `load is below run.loadResume ${loadResume}: the run goes on`);
      return { load: null, waitedMs };
    }
    n = next;
  }
  return { load: n, waitedMs };
}

/**
 * The stop of a wait that ran out: the `limit` event with the reason `load` and `returnTo` this step; `run.loadStop`
 * keeps the numbers. `what` starts the end of the printed line.
 */
function stopForLoad(ctx: Ctx, n: number, waitedMs: number, what: string): StepEvent {
  const { loadResume, maxLoad } = ctx.cfg;
  ctx.run.loadStop = { load: Math.round(n * 100) / 100, maxLoad, loadResume, waitedSec: Math.round(waitedMs / 1000) };
  say(ctx, `load ${loadText(n)} stayed at or above run.loadResume ${loadResume} for ${Math.round(waitedMs / 60_000)} min: ${what} at gate:limit (load)`);
  return toLimit(ctx.run, "load", ctx.run.next);
}

/**
 * Defect 134: before the rerun of a base check that was red by test time limits only. Waits as the load pause does when
 * the load is not below `loadResume`, also under `maxLoad`. Null means rerun; a load that stays high for `holdMs` stops
 * the run as the load pause does, with no rerun.
 */
export async function settleLoad(ctx: Ctx): Promise<StepEvent | null> {
  const first = senseLoad(ctx);
  const { loadResume } = ctx.cfg;
  if (first === null || first < loadResume) return null;
  say(ctx, `load ${loadText(first)} is not below run.loadResume ${loadResume}: waiting before the rerun`);
  const { load, waitedMs } = await waitForResume(ctx, first);
  return load === null ? null : stopForLoad(ctx, load, waitedMs, "the base check is not rerun; the run stops");
}

/**
 * Before a step: the sensor, then the load pause. Null means go on. A load that stays at or above `loadResume` for `holdMs`
 * gives the `limit` event with the reason `load` and `returnTo` this step; `run.loadStop` keeps the numbers.
 */
export async function guardLoad(ctx: Ctx, kind: StepKind): Promise<StepEvent | null> {
  const first = senseLoad(ctx);
  if (first === null || first <= ctx.cfg.maxLoad || !PAUSED.includes(kind)) return null;
  const { loadResume, maxLoad } = ctx.cfg;
  say(ctx, `load ${loadText(first)} is above run.maxLoad ${maxLoad}: cleaning up this run's processes, then waiting for a load below run.loadResume ${loadResume}`);
  const { load: n, waitedMs } = await waitForResume(ctx, first);
  return n === null ? null : stopForLoad(ctx, n, waitedMs, "the run stops");
}
