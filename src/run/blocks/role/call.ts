/**
 * One role call as the steps see it: the schema re-run (AC-37), infra and abort (AC-36, AC-51), and the endings
 * that are a failed attempt or a role re-run (AC-38). The scout's call is one attempt that never throws a
 * `RunError` (`oneCall`, scout1 AC-10). The fuse, the limits and the one call itself are in `call-limits.ts` and
 * `call-attempt.ts`.
 */
import { RunError } from "../../../shared/errors.js";
import type { Model } from "../../../adapters/claude/types.js";
import type { Role } from "../../core/types/types.js";
import { callOnce } from "./call-attempt.js";
import type { CallTarget } from "./call-limits.js";
import { Interrupted, resumeHint, type Ctx } from "../../adapters/run/context.js";

export type RoleResult<T> =
  | { kind: "ok"; value: T }
  /** The fuse is reached: before the call, or the call hit `error_max_budget_usd` (`midCall`, its edits stay). */
  | { kind: "fuse"; midCall: boolean }
  /** max turns, error during execution, or the step timeout: the reason goes to feedback; `ending` names which. */
  | { kind: "failed"; message: string; ending: "turns" | "exec-error" | "timeout" };

/**
 * Q1: the network or proxy failed on every call of `callOnce`. It is a `RunError(1)` for a role that has no
 * gate:limit; the implement step catches it and stops at gate:limit (reason network).
 */
export class NetworkStop extends RunError {
  constructor(role: Role, message: string, next: string, hint: string) {
    super(`The ${role} call failed: ${message}. The run stays at ${next}; fix the cause, then ${hint}.`, 1);
  }
}

/** Why a scout call gave no output (scout1 AC-10): its ending, as the no-map line names it. */
type NoOutputReason = "infra" | "schema" | "max-turns" | "timeout" | "exec-error";

type OneCallResult<T> =
  | { kind: "ok"; value: T }
  | { kind: "fuse"; midCall: boolean }
  | { kind: "none"; reason: NoOutputReason };

/**
 * The scout's call (scout1 AC-10): one attempt that never throws a `RunError`. Infra, schema (also a parse failure
 * after `ok`), max turns, timeout and exec-error end it with `none` and no second call. The fuse is as in
 * `roleCall`; an abort is `Interrupted` (v04 AC-51). Only a parsed `ok` adds its denials to `humanDecisions`.
 */
export async function oneCall<T>(
  ctx: Ctx,
  target: CallTarget,
  model: Model,
  prompt: string,
  parse: (v: unknown) => T | string,
  effort?: string
): Promise<OneCallResult<T>> {
  const o = await callOnce(ctx, target, model, prompt, effort);
  if (o === null) return { kind: "fuse", midCall: false };
  switch (o.kind) {
    case "aborted":
      throw new Interrupted();
    case "budget":
      return { kind: "fuse", midCall: true };
    case "infra":
    case "schema":
    case "timeout":
    case "exec-error":
      return { kind: "none", reason: o.kind };
    case "turns":
      return { kind: "none", reason: "max-turns" };
    case "ok": {
      const value = parse(o.output);
      if (typeof value === "string") return { kind: "none", reason: "schema" };
      ctx.run.humanDecisions.push(...o.denials);
      return { kind: "ok", value };
    }
  }
}

/**
 * Calls `target.role` with `prompt`. A schema mismatch is re-run once with the same prompt; a second one,
 * and any infrastructure failure, is a `RunError(1)` with `next` kept. Permission denials go to
 * `humanDecisions` (AC-32). The run file is written before each call so the call count survives a kill.
 */
export async function roleCall<T>(
  ctx: Ctx,
  target: CallTarget,
  model: Model,
  prompt: string,
  parse: (v: unknown) => T | string,
  /** implement and scout only: the route's effort, passed as `--effort` and shown in the head line. */
  effort?: string
): Promise<RoleResult<T>> {
  const { run } = ctx;
  const role = target.role;
  let mismatch = "";
  for (let round = 0; round < 2; round++) {
    const o = await callOnce(ctx, target, model, prompt, effort);
    if (o === null) return { kind: "fuse", midCall: false };
    switch (o.kind) {
      case "aborted":
        throw new Interrupted();
      case "infra":
        if (o.network === true) throw new NetworkStop(role, o.message, run.next, resumeHint(run.id));
        throw new RunError(
          `The ${role} call failed: ${o.message}. The run stays at ${run.next}; fix the cause, then ${resumeHint(run.id)}.`,
          1
        );
      case "budget":
        return { kind: "fuse", midCall: true };
      case "turns":
      case "exec-error":
      case "timeout":
        return { kind: "failed", message: o.message, ending: o.kind };
      case "schema":
        mismatch = o.message;
        continue;
      case "ok": {
        const value = parse(o.output);
        if (typeof value === "string") {
          mismatch = value;
          continue;
        }
        ctx.run.humanDecisions.push(...o.denials);
        return { kind: "ok", value };
      }
    }
  }
  throw new RunError(
    `The ${role} output did not match its schema twice (${mismatch}). The run stays at ${run.next}; ${resumeHint(run.id)} tries again.`,
    1
  );
}

/**
 * A judgment role (clarify, spec, plan, review) has no attempts: a turns / error / timeout ending is re-run
 * once with the reason as feedback, then it is a `RunError(1)` (AC-38). `model` is opus but for a small review
 * (cycle1 AC-5).
 */
export async function judgeCall<T>(
  ctx: Ctx,
  role: Exclude<Role, "implement">,
  prompt: (feedback: string | null) => string,
  parse: (v: unknown) => T | string,
  model: Model = "opus"
): Promise<Exclude<RoleResult<T>, { kind: "failed" }>> {
  let feedback: string | null = null;
  for (let round = 0; round < 2; round++) {
    const r: RoleResult<T> = await roleCall(ctx, { role }, model, prompt(feedback), parse);
    if (r.kind !== "failed") return r;
    feedback = `FROM THE PROGRAM: the previous ${role} call ended early: ${r.message}.`;
  }
  throw new RunError(
    `The ${role} call ended early twice (${feedback ?? ""}). The run stays at ${ctx.run.next}; ${resumeHint(ctx.run.id)} tries again.`,
    1
  );
}
