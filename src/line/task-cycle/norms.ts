/**
 * The built-in run name `norms`: the harness script `.claude/bin/health` measures the files changed on the branch against the
 * limits of gates.json. A broken limit is never the writer's to fix (it must not split an old file on its own), so it stops for a human.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CheckRun } from "../../run/blocks/check/checks.js";
import type { StepResult } from "./types.js";

export const HEALTH_SCRIPT = ".claude/bin/health";

/** The stop when the script is not there; null when it is. */
export function healthMissing(dir: string): StepResult | null {
  return existsSync(join(dir, HEALTH_SCRIPT)) ? null : { outcome: "blocked", reason: `norms cannot run: ${HEALTH_SCRIPT} is missing` };
}

/** The line that `.claude/bin/health` prints when a limit is broken (templates/claude/bin/health). */
const OVER_LIMIT = "SLO broken:";

/**
 * How a script that ended with a code other than 0 ends the step. Only exit 1 with the line `SLO broken:` is a limit that is
 * broken: that is the stop `norms`. Any other end is a script that did not measure: the stop `blocked`.
 */
export function normsEnd(r: CheckRun): StepResult {
  if (r.exit === 1 && r.tail.includes(OVER_LIMIT)) return { outcome: "norms", reason: `a code norm is over its limit (${HEALTH_SCRIPT} exit 1)\n${r.tail}` };
  return { outcome: "blocked", reason: `norms cannot run: ${HEALTH_SCRIPT} ended with exit code ${r.exit}\n${r.tail}` };
}
