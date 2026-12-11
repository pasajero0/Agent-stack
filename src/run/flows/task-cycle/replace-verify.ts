/**
 * gate:limit `e <command>`: replace the stopped plan task's verify. Spec: docs/specs/defer1/SPEC.md, Contract
 * "Replace verify", AC-3, AC-9, AC-10. Order: check the command; record the gate and the change, set `handFix` and
 * `returnTo`, write the run file; then write the plan file. The checks run next with no implement call and no attempt;
 * a red check stops at gate:limit again through `handFix` (cycle/checks.ts).
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { checkAllowed, checkFailed } from "../../core/config/allow-list.js";
import { isRecord } from "../../../utils/is-record.js";
import { RunError } from "../../core/rules/errors.js";
import { writeRun } from "../../core/run-file/store.js";
import type { CycleRecord } from "../../core/types/types.js";
import { invalid } from "../../blocks/gate/card.js";
import { resumeHint, type Ctx } from "../../adapters/run/context.js";
import { CONTROL, LIMITS } from "./defer.js";
import { recordGate } from "../../blocks/gate/common.js";
import { neverFails, planPath } from "../../adapters/run/plan-file.js";
import { taskNext, type StepEvent } from "../../core/rules/transitions.js";

const MAX_COMMAND = 500;

/** True for `e` alone or `e` and text: the answer is a new verify, valid or not. */
export const isReplaceAnswer = (s: string): boolean => /^e(\s|$)/.test(s);

/**
 * The Contract's refusal of the new verify `cmd` for task `id` whose verify is now `now`, in the Contract's order,
 * or null. A failed allow list check is no refusal: it exits 1 (allow1's text), and the run keeps waiting.
 */
function refusal(ctx: Ctx, id: string, now: string, cmd: string): string | null {
  if (cmd === "") return "Answer e and the new verify command.";
  if (cmd.length > MAX_COMMAND || CONTROL.test(cmd)) return "The verify must be one line of at most 500 characters.";
  if (cmd === now.trim()) return `${id}'s verify is already this command; answer v to run the checks again.`;
  const never = neverFails(cmd);
  if (never !== null) return `The new verify cannot fail (${never}); give a command that can fail.`;
  const r = checkAllowed(ctx.projectDir, cmd);
  if (r.kind === "failed") throw new RunError(checkFailed(r.why, resumeHint(ctx.run.id)), 1);
  if (r.kind === "refused") return `The new verify is refused by the allow list (${r.why}). Add an entry to run.allowedCommands by hand, or give another command.`;
  return null;
}

/**
 * Writes task `id`'s `verify` and sets its `passes` to false in the plan file `file`; nothing else changes. Through a
 * temp file and a rename, so a kill leaves the old file or the new one.
 */
export function writeTaskVerify(file: string, id: string, verify: string): void {
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!isRecord(raw) || !Array.isArray(raw.tasks)) throw new RunError(`${file} has no tasks array; the new verify was not written.`, 1);
  const tasks: unknown[] = raw.tasks.map((t: unknown) => (isRecord(t) && t.id === id ? { ...t, verify, passes: false } : t));
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ ...raw, tasks }, null, 2)}\n`);
  renameSync(tmp, file);
}

/**
 * AC-13: a driver killed after the run file write leaves the plan file old. If the newest gate record is a
 * replace-verify of task `t` (its newest change has the record's command) and the plan does not hold that
 * command, write it now, before the checks. The record has no task id; the change on `t` ties it to `t`, so the
 * next task's checks never take another task's command.
 */
export function finishReplaceVerify(ctx: Ctx, t: CycleRecord): void {
  const { run } = ctx;
  const last = run.gates[run.gates.length - 1];
  if (last === undefined || last.decision !== "replace-verify" || last.comment === null || run.stage === null) return;
  if (t.verifyChanges?.at(-1)?.to !== last.comment) return;
  if (ctx.mode.taskInfo(ctx, t.id).verify.trim() === last.comment) return;
  writeTaskVerify(planPath(ctx.projectDir, run.stage), t.id, last.comment);
}

/**
 * `e <command>` for the stopped plan task (the caller checked the scope). A refusal (AC-9) goes through the gate's
 * invalid answer: null at a terminal, nothing written. Accepted: the checks of the task run next (AC-3).
 */
export function replaceVerifyAnswer(ctx: Ctx, t: CycleRecord, answer: string): StepEvent | null {
  const { run } = ctx;
  const limit = LIMITS.find((x) => x === run.limitReason);
  if (limit === undefined || run.stage === null) throw new Error(`gate:limit (${String(run.limitReason)}) takes no e`);
  const cmd = answer.slice(1).trim();
  const from = ctx.mode.taskInfo(ctx, t.id).verify;
  const why = refusal(ctx, t.id, from, cmd);
  if (why !== null) {
    invalid(ctx, why);
    return null;
  }
  // The run file first: the record says what the plan file must hold, so a kill before its write is finished later.
  recordGate(ctx, "gate:limit", "replace-verify", cmd, { reason: limit });
  t.verifyChanges = [...(t.verifyChanges ?? []), { from, to: cmd, at: new Date().toISOString() }];
  run.handFix = limit;
  run.returnTo = taskNext("checks", t.id);
  writeRun(ctx.projectDir, run);
  writeTaskVerify(planPath(ctx.projectDir, run.stage), t.id, cmd);
  ctx.out(`${t.id} verify replaced: ${cmd}. The checks run again; no attempt is counted.`);
  return { type: "resume" };
}
