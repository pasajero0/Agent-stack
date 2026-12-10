/**
 * One end of a run (ADR 0019, used twice, one block): the loop, the stale cleanup-off cancel in `drive` and the
 * cancel at gate:cleanup-off all end a run here, so every end closes the step, saves, releases the lock, runs the
 * end step (metrics) and prints the end text.
 */
import { releaseLock, writeRun } from "../../core/run-file/store.js";
import type { RunFile } from "../../core/types/types.js";
import type { Ctx } from "../../adapters/run/context.js";
import { cancelledText, finishedText } from "./end-texts.js";
import { closeStep } from "../../adapters/env/timing.js";

export async function endRun(ctx: Ctx, run: RunFile, status: "finished" | "cancelled"): Promise<void> {
  run.status = status;
  closeStep(run);
  writeRun(ctx.projectDir, run);
  releaseLock(ctx.projectDir);
  try {
    await ctx.atEnd?.(ctx.projectDir, run.id, ctx.out);
  } catch (e) {
    // Q1: the end step never changes how the run ends.
    ctx.out(`End step failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  ctx.out(status === "finished" ? finishedText(run) : cancelledText(ctx.projectDir, run));
}
