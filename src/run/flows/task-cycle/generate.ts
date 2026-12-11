/** The generate step: `commands.generate` runs after each implement call, so a script, not a model, writes those files. */
import type { Ctx } from "../../adapters/run/context.js";
import { runCheckStep } from "../../blocks/check/driver-check.js";
import { failAttempt } from "./retry.js";
import type { CycleRecord } from "../../core/types/types.js";
import type { StepEvent } from "../../core/rules/transitions.js";

/**
 * Runs each generate command in order through the one check entry, so its time and output reach the progress log.
 * The first non-zero exit is a failed attempt with its output as feedback; null when all are green or none is set.
 */
export async function runGenerators(ctx: Ctx, task: CycleRecord): Promise<StepEvent | null> {
  const list = ctx.cfg.commands.generate ?? [];
  const count = list.length;
  for (let i = 0; i < count; i++) {
    const cmd = list[i] ?? "";
    const r = await runCheckStep(ctx, cmd, "commands.generate", { note: { number: i + 1, count }, onTimeout: { throw: "generate command" } });
    if (r.skipped || r.exit === 0) continue;
    return failAttempt(ctx, task, `Generate command failed: \`${cmd}\` exited ${r.exit}. The driver runs it after you; fix what it reports. Last lines of its output:\n${r.tail}`);
  }
  return null;
}
