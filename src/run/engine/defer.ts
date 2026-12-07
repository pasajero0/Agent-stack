/**
 * gate:limit `d <reason>`: defer the stopped plan task. Spec: docs/specs/defer1/SPEC.md, Contract "Defer", AC-1,
 * AC-8, AC-13, AC-14. Order (m6): (1) record the gate and `deferred`, write the run file; (2) save the task diff as
 * the deferral patch, once; (3) reset the tree to the task base. Steps 2 and 3 can run again on `--resume`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../errors.js";
import { git, type GitResult } from "../git.js";
import { runDir, writeRun } from "../store.js";
import type { Deferred, CycleRecord } from "../types.js";
import { invalid } from "./card.js";
import { resumeHint, type Ctx } from "./context.js";
import { recordGate } from "./gates/common.js";
import { specPath } from "./plan-file.js";
import { parseNext, type StepEvent } from "./transitions.js";

type DeferLimit = Deferred["limitReason"];

/** The limit reasons where `d` and `e` apply (also used by replace-verify.ts). */
export const LIMITS: readonly DeferLimit[] = ["attempts", "blocked", "review-loop"];
const MAX_REASON = 200;
/** C0, DEL and C1 control characters. */
export const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

const short = (sha: string): string => sha.slice(0, 7);

/**
 * Steps 2 or 3 failed after the deferral was recorded (AC-14). The loop keeps the run as it is, even under
 * `--answer`, so `--resume` finishes the deferral.
 */
export class DeferFailed extends RunError {
  constructor(message: string) {
    super(message, 1);
    this.name = "DeferFailed";
  }
}

/** True for `d` alone or `d` and text: the answer is a defer, valid or not. */
export const isDeferAnswer = (s: string): boolean => /^d(\s|$)/.test(s);

/** The reason after `d`, or the Contract's refusal text. */
export function parseDeferReason(s: string): { reason: string } | { refusal: string } {
  const reason = s.slice(1).trim();
  if (reason === "") return { refusal: "Answer d and the reason for deferring the task." };
  if (reason.length > MAX_REASON || CONTROL.test(reason)) return { refusal: "The reason must be one line of at most 200 characters." };
  return { reason };
}

/** `.claude/tmp/runs/<id>/deferred-<task>.patch`, relative to the project. */
const patchPath = (ctx: Ctx, task: string): string => `.claude/tmp/runs/${ctx.run.id}/deferred-${task}.patch`;

/** The task diff's pathspec: everything but `.claude/tmp/` and the stage's spec file (Contract). */
function taskPathspec(ctx: Ctx): string[] {
  const spec = ctx.run.stage === null ? [] : [`:(exclude)${specPath(ctx.cfg, ctx.run.stage)}`];
  return [".", ":(exclude).claude/tmp", ...spec];
}

function must(r: GitResult, what: string): GitResult {
  if (!r.ok) throw new Error(`git ${what} failed: ${(r.stderr || r.stdout).trim()}`);
  return r;
}

/**
 * Runs `use` with a temporary index that holds the working tree (tracked, deleted and untracked files, ignored
 * ones left out) on top of HEAD, so `git diff --cached <base>` is the whole task diff. The real index is untouched.
 */
function withTreeIndex<T>(ctx: Ctx, use: (g: (args: string[]) => GitResult) => T): T {
  const index = join(runDir(ctx.projectDir, ctx.run.id), "defer.index");
  const g = (args: string[]): GitResult => {
    const r = spawnSync("git", args, { cwd: ctx.projectDir, encoding: "utf8", env: { ...process.env, GIT_INDEX_FILE: index } });
    const code = r.status ?? 1;
    return { ok: code === 0, code, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  };
  rmSync(index, { force: true });
  try {
    must(g(["read-tree", "HEAD"]), "read-tree");
    const added = g(["add", "-A", "--", ...taskPathspec(ctx)]);
    // When `.gitignore` ignores `.claude/`, git refuses the exclude of `.claude/tmp`; `add -A` skips ignored paths
    // by itself, so the plain `.` is enough there. The spec file stays out of the diff through the diff pathspec.
    if (!added.ok && /ignored by one of your \.gitignore/.test(added.stderr)) must(g(["add", "-A", "--", "."]), "add");
    else must(added, "add");
    return use(g);
  } finally {
    rmSync(index, { force: true });
  }
}

/** True when the task diff since `base` is empty (also replan.ts). */
export function diffEmpty(ctx: Ctx, base: string): boolean {
  return withTreeIndex(ctx, (g) => {
    const r = g(["diff", "--cached", "--quiet", "--no-ext-diff", base, "--", ...taskPathspec(ctx)]);
    if (r.code === 0) return true;
    if (r.code === 1) return false;
    throw new RunError(`git diff failed: ${(r.stderr || r.stdout).trim()}`, 1);
  });
}

/** Step 2: the task diff in `git diff --binary` form, through a temp file and a rename (also the replan patch). */
export function writePatch(ctx: Ctx, base: string, rel: string): void {
  const file = join(ctx.projectDir, rel);
  const tmp = `${file}.tmp`;
  withTreeIndex(ctx, (g) =>
    must(
      g(["diff", "--cached", "--binary", "--no-ext-diff", "--no-textconv", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", `--output=${tmp}`, base, "--", ...taskPathspec(ctx)]),
      "diff"
    )
  );
  renameSync(tmp, file);
}

/** Step 3: HEAD and the tree back at `base`; `.claude/tmp/` and the spec file are not touched (also replan.ts). */
export function resetToBase(ctx: Ctx, base: string): void {
  const dir = ctx.projectDir;
  const paths = taskPathspec(ctx);
  must(git(dir, ["reset", "-q", base]), "reset");
  must(git(dir, ["checkout", "-q", base, "--", ...paths]), "checkout");
  must(git(dir, ["clean", "-fdq", "--", ...paths]), "clean");
}

export const aboveBase = (ctx: Ctx, base: string): boolean => git(ctx.projectDir, ["merge-base", "--is-ancestor", base, "HEAD"]).ok;

const notAbove = (task: string, base: string): string => `HEAD is not above ${task}'s base ${short(base)}; move the branch back, then`;

/** Steps 2 and 3, then the next task's implement or gate:accept. A failure exits 1; the deferral stays recorded. */
function finishDefer(ctx: Ctx, t: CycleRecord, d: Deferred): StepEvent {
  const base = t.taskBase;
  if (base !== null) {
    if (!aboveBase(ctx, base)) throw new DeferFailed(`${notAbove(t.id, base)} ${resumeHint(ctx.run.id)}.`);
    let step = "the patch write";
    try {
      if (d.patch !== null && !existsSync(join(ctx.projectDir, d.patch))) writePatch(ctx, base, d.patch);
      step = "the reset";
      resetToBase(ctx, base);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      throw new DeferFailed(`${t.id} is deferred, but ${step} failed: ${why}\nFix the cause, then ${resumeHint(ctx.run.id)} finishes the deferral.`);
    }
    const kept = d.patch === null ? "no changes to keep" : `its work is saved in ${d.patch}`;
    ctx.out(`${t.id} deferred (${d.limitReason}): ${kept}; the tree is back at ${short(base)}.`);
  }
  const next = ctx.mode.nextTaskAfter(ctx, t.id);
  return next === null ? { type: "deferred-last" } : { type: "deferred", task: next };
}

/** AC-13: on `--resume` at gate:limit with the stopped task already deferred, finish it without asking; else null. */
export function resumeDefer(ctx: Ctx): StepEvent | null {
  const id = ctx.run.returnTo ? parseNext(ctx.run.returnTo).task : null;
  const t = ctx.run.tasks.find((x) => x.id === id);
  return t?.deferred ? finishDefer(ctx, t, t.deferred) : null;
}

/**
 * `d <reason>` for the stopped plan task (the caller checked the reason and the scope). A refusal (AC-8) goes
 * through the gate's invalid answer: null at a terminal, nothing written or reset.
 */
export function deferAnswer(ctx: Ctx, t: CycleRecord, answer: string): StepEvent | null {
  const limit = LIMITS.find((x) => x === ctx.run.limitReason);
  if (limit === undefined) throw new Error(`gate:limit (${String(ctx.run.limitReason)}) takes no d`);
  const parsed = parseDeferReason(answer);
  if ("refusal" in parsed) {
    invalid(ctx, parsed.refusal);
    return null;
  }
  const base = t.taskBase;
  if (base !== null && !aboveBase(ctx, base)) {
    invalid(ctx, `${notAbove(t.id, base)} answer again.`);
    return null;
  }
  const empty = base === null || diffEmpty(ctx, base);
  // Step 1: the record first, so a failure later is finished by --resume (m6).
  recordGate(ctx, "gate:limit", "defer", parsed.reason, { reason: limit });
  const d: Deferred = { reason: parsed.reason, limitReason: limit, at: new Date().toISOString(), patch: empty ? null : patchPath(ctx, t.id) };
  t.deferred = d;
  writeRun(ctx.projectDir, ctx.run);
  return finishDefer(ctx, t, d);
}
