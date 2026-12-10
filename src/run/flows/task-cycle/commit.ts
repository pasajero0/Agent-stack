/**
 * The commit step. Spec: docs/specs/v04/SPEC.md, AC-20, AC-25, AC-42, AC-46, AC-55; docs/specs/cycle1/SPEC.md
 * (cycle1).
 */
import { commitPaths, dirtyPaths, git, headSha, normaliseHeader, taskDiffPaths } from "../../adapters/git/git.js";
import type { StepHandler } from "../../adapters/run/context.js";
import { baseOf, taskOf } from "../../blocks/check/task-core.js";
import type { StepEvent } from "../../core/rules/transitions.js";
import { lastImplement } from "./implement.js";
import { failAttempt } from "./retry.js";
import { stageSpec } from "./review.js";

/**
 * Commits exactly the task diff with the normalised header (AC-20, AC-25). A HEAD that already carries the
 * header or a hand-fix commit is recorded (AC-55); an empty diff is `"empty"` (AC-46); a refusal is a new
 * attempt (AC-42).
 */
export const commit: StepHandler = async (ctx, id) => {
  const task = taskOf(ctx, id);
  const dir = ctx.projectDir;
  const base = baseOf(task);
  const after = (): StepEvent => {
    const next = ctx.mode.nextTaskAfter(ctx, task.id);
    return next === null ? { type: "committed-last" } : { type: "committed", task: next };
  };
  const out = lastImplement(ctx);
  const header = normaliseHeader(out.commit.type, ctx.run.mode === "story" ? ctx.run.stage : "task", out.commit.subject);
  const head = headSha(dir);
  if (head !== base && git(dir, ["log", "-1", "--format=%s"]).stdout.trim() === header) {
    task.commit = head;
    return after();
  }
  // defer1: the spec file is never in a task commit, also after `v` or `e` with a spec edit in the tree.
  const spec = stageSpec(ctx);
  const work = (paths: string[]): string[] => paths.filter((p) => p !== spec);
  // Q1: a commit the human made by hand (gate:limit `v`) carries the task: with nothing left to commit, it is the
  // task's commit. Without that record a commit on the branch is not the task's (a kept commit).
  const hand = task.handCommit;
  const isAncestor = (a: string, b: string): boolean => git(dir, ["merge-base", "--is-ancestor", a, b]).ok;
  if (hand !== undefined && hand !== base && work(dirtyPaths(dir)).length === 0 && isAncestor(base, hand) && isAncestor(hand, head)) {
    task.commit = hand;
    return after();
  }
  // Against HEAD, not the base: a commit kept on the branch is already committed, and git refuses its deleted paths.
  const paths = work(taskDiffPaths(dir, head));
  if (paths.length === 0) {
    task.commit = "empty";
    return after();
  }
  const c = commitPaths(dir, paths, header);
  if (!c.ok || c.sha === null) return failAttempt(ctx, task, `The commit was refused by git:\n${c.output.trim()}`);
  task.commit = c.sha;
  return after();
};
