/**
 * What gate:accept and gate:measure share: the final check, the source they decide on, and the fix task of a
 * reject. Kept apart from accept.ts and measure.ts, so neither imports the other back. Spec: AC-21, AC-22,
 * AC-25, AC-61, AC-68.
 */
import { type CheckRun } from "../../checks.js";
import { dirtyPaths, git, headSha } from "../../git.js";
import { fixId, isFixId } from "../../task-ids.js";
import { sha256 } from "../card.js";
import { Interrupted, newTask, type Ctx } from "../context.js";
import { driverCheck } from "../driver-check.js";
import { timedOutError } from "../task-core.js";

/** The mode's final check, run once more before gate:accept (AC-21, AC-61); null when the mode has none. */
export async function finalCheck(ctx: Ctx): Promise<CheckRun | null> {
  const item = ctx.mode.finalCheck?.(ctx) ?? null;
  if (item === null) return null;
  const r = await driverCheck(ctx, item.cmd, "final verify", { final: true });
  if (r.aborted) throw new Interrupted();
  if (r.timedOut) throw timedOutError(ctx, "final check", r);
  return r;
}

/**
 * What gate:accept decides on: the HEAD commit, plus a hash of the uncommitted changes when there are any, so a
 * hand edit made while the gate waited rebuilds the card (AC-68). It is the measure source of gate:measure too.
 */
export function acceptSource(dir: string): string {
  const head = headSha(dir);
  const dirty = dirtyPaths(dir);
  if (dirty.length === 0) return head;
  // Binary and untracked content counts too; the user's diff drivers do not.
  const diff = git(dir, ["diff", "HEAD", "--binary", "--no-ext-diff", "--no-textconv", "--", ".", ":(exclude).claude/tmp"]).stdout;
  const untracked = git(dir, ["ls-files", "--others", "--exclude-standard", "-z", "--", ".", ":(exclude).claude/tmp"]).stdout.split("\0").filter((p) => p !== "");
  const blobs = untracked.length === 0 ? "" : git(dir, ["hash-object", "--stdin-paths"], untracked.join("\n")).stdout;
  return `${head}+${sha256(dirty.join("\n") + diff + untracked.join("\n") + blobs).slice(0, 12)}`;
}

/** The fix task fix-<k> for a gate:accept reject (AC-22, AC-25). */
export function newFixTask(ctx: Ctx, comment: string, feedback = `The human rejected the result at gate:accept: ${comment}`): string {
  const k = ctx.run.tasks.filter((t) => isFixId(t.id)).length + 1;
  const task = newTask(fixId(k));
  task.lastFeedback = feedback;
  ctx.run.tasks.push(task);
  return task.id;
}
