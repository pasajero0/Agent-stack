/** One comparison for two folders: a command whose whole text is the verify of the task. */
import type { Run } from "../runner/types.js";

/** The name is a command whose whole text is the verify of the task. */
export function isTheVerify(run: Run, name: string): boolean {
  const verify = run.job.task.verify.trim();
  const texts = run.commands.get(name) ?? [];
  return verify !== "" && texts.length === 1 && texts[0]!.trim() === verify;
}
