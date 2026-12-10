/**
 * Helpers every task step shares: the task, its base, the limit gate, build and lint items and a check timeout (the failed
 * attempt is in cycle/retry.ts). Spec: docs/specs/v04/SPEC.md, AC-19, AC-31, AC-33, AC-56, AC-60. Imports no step module (no cycle).
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { lintRuns, type CheckRun } from "./checks.js";
import { RunError } from "../../core/rules/errors.js";
import { taskDiffPaths } from "../../adapters/git/git.js";
import { needsBuild } from "../../adapters/env/stale-build.js";
import type { LimitReason, Next, CycleRecord } from "../../core/types/types.js";
import { findTask, resumeHint, type CheckItem, type Ctx } from "../../adapters/run/context.js";
import { relatedSources } from "./related-files.js";
import { changedFiles } from "./test-files.js";
import type { StepEvent } from "../../core/rules/transitions.js";

/** The task of a task step; a `next` without one is an engine bug. */
export function taskOf(ctx: Ctx, id: string | null): CycleRecord {
  if (id === null) throw new Error(`step ${ctx.run.next} has no task`);
  return findTask(ctx, id);
}

export function baseOf(task: CycleRecord): string {
  if (task.taskBase === null) throw new Error(`task ${task.id} has no taskBase yet`);
  return task.taskBase;
}

/** Goes to gate:limit for `reason`; retry or raise there returns to `returnTo` (AC-31). */
export function toLimit(ctx: Ctx, reason: LimitReason, returnTo: Next): StepEvent {
  ctx.run.limitReason = reason;
  ctx.run.returnTo = returnTo;
  return { type: reason === "fuse" ? "fuse" : "limit" };
}

/**
 * Defect 122: the build that goes before the commands of a step, or nothing. This package's tests start bin/cli.mjs,
 * which loads dist/; an old dist/ would test old code. The running driver keeps the code it loaded.
 */
export function buildItems(ctx: Ctx): CheckItem[] {
  return needsBuild(ctx.projectDir) ? [{ label: "build", cmd: "pnpm build" }] : [];
}

/** Lint entries of the checks: per lint file, once without `{file}`, or one skipped entry when empty (AC-19, AC-56). */
export function lintItems(ctx: Ctx, task: CycleRecord): CheckItem[] {
  const lint = ctx.cfg.commands.lint;
  if (lint.trim() === "") return [{ label: "lint", cmd: "" }];
  const files = taskDiffPaths(ctx.projectDir, baseOf(task));
  return lintRuns(lint, files, ctx.cfg.lintMatch, ctx.projectDir).map((cmd) => ({ label: "lint", cmd }));
}

/**
 * Q1: the changed source files that send the task to the related step before its commit; none when
 * `commands.related` is not set or the task changed no source file.
 */
export function taskRelatedSources(ctx: Ctx, task: CycleRecord): string[] {
  if ((ctx.cfg.commands.related?.trim() ?? "") === "") return [];
  return relatedSources(changedFiles(ctx.projectDir, baseOf(task)), ctx.cfg.testGlobs);
}

/**
 * A verify killed on timeout (or as hung) cannot run its EXIT trap, so its lock stays; the driver killed it, so the lock
 * is the driver's to drop. Otherwise the next verify waits 60 s and fails (AC-60).
 */
export function dropVerifyLock(ctx: Ctx, r: CheckRun): void {
  const stage = ctx.run.stage;
  if (stage !== null && r.cmd.startsWith(".claude/bin/verify")) {
    rmSync(join(ctx.projectDir, ".claude", "tmp", stage, ".verify.lock"), { recursive: true, force: true });
  }
}

/** Which limit stopped a timed-out check, and its gates.json key (Q1: the silence limit or the full one). */
export function timeoutWhy(ctx: Ctx, r: CheckRun): { text: string; key: "checkTimeoutMin" | "checkSilentMin" } {
  return r.silent === true
    ? { text: `timed out: silent ${ctx.cfg.checkSilentMin} min on two runs (checkSilentMin)`, key: "checkSilentMin" }
    : { text: `timed out after ${ctx.cfg.checkTimeoutMin} min (checkTimeoutMin)`, key: "checkTimeoutMin" };
}

/**
 * A check that ran past `checkTimeoutMin` (AC-60): exit 1 with `next` kept and no attempt counted. A hang is the
 * environment's (a package manager waiting on the network), not the code's, so it does not go back to implement.
 */
export function timedOutError(ctx: Ctx, step: string, r: CheckRun, note = ""): RunError {
  dropVerifyLock(ctx, r);
  const why = timeoutWhy(ctx, r);
  return new RunError(
    `${step}: \`${r.cmd}\` ${why.text}.${note === "" ? "" : ` ${note}`} No attempt was counted. Fix what hangs, or raise run.${why.key} in gates.json, then ${resumeHint(ctx.run.id)} runs the checks again.\n${r.tail}`,
    1
  );
}
