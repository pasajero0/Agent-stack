/**
 * The built-in run name `norms`: the harness script `.claude/bin/health` measures the files changed on the branch against the
 * limits of gates.json. A broken limit is never the writer's to fix (it must not split an old file on its own), so it stops for a human.
 * A human may accept a broken measure (`agent-stack resume --accept-norm`); the step then passes it on this branch.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CheckRun } from "../run/blocks/check/checks.js";
import { acceptedNote, judge, parseBroken, readAccepted } from "../guards/accepted-norms.js";
import type { Run, StepResult } from "../runner/types.js";

export const HEALTH_SCRIPT = ".claude/bin/health";

/** A check run of the script, with the whole output (stdout and stderr) in `full`. */
export interface HealthRun extends CheckRun {
  full?: string;
}

/** The stop when the script is not there; null when it is. */
export function healthMissing(dir: string): StepResult | null {
  return existsSync(join(dir, HEALTH_SCRIPT)) ? null : { outcome: "blocked", reason: `norms cannot run: ${HEALTH_SCRIPT} is missing` };
}

/** The line that `.claude/bin/health` prints when a limit is broken (templates/claude/bin/health). */
const OVER_LIMIT = "SLO broken:";

/** Does this end of the script mean that a limit is broken (and not that the script could not measure)? */
export const isBroken = (r: HealthRun): boolean => r.exit === 1 && (r.full ?? r.tail).includes(OVER_LIMIT);

/**
 * How a script that ended with a code other than 0 ends the step. Only exit 1 with the line `SLO broken:` is a limit that is
 * broken: that is the stop `norms`, unless a human accepted every broken measure on this branch: then null, and one note for
 * each measure in `notes`. Any other end is a script that did not measure: the stop `blocked`.
 */
export function normsEnd(run: Run, r: HealthRun, notes: string[]): StepResult | null {
  if (!isBroken(r)) return { outcome: "blocked", reason: `norms cannot run: ${HEALTH_SCRIPT} ended with exit code ${r.exit}\n${r.tail}` };
  const stop = (more: string[]): StepResult => ({ outcome: "norms", reason: [`a code norm is over its limit (${HEALTH_SCRIPT} exit 1)`, r.tail, ...more].join("\n") });
  const read = readAccepted(run.job.projectDir);
  if ("why" in read) return stop([read.why]);
  const { measures, unread } = parseBroken(r.full ?? r.tail, run.job.projectDir);
  if (unread.length > 0) return stop([`these broken measures could not be read, so they are not accepted: ${unread.join(", ")}`]);
  const { taken, missing } = judge(measures, read.entries, run.watched.branch);
  if (measures.length === 0 || missing.length > 0) return stop([]);
  notes.push(...taken.map((t) => acceptedNote(t.measure, t.norm)));
  return null;
}
