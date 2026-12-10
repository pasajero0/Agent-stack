/**
 * What one role call is given: the target, the fuse (AC-35), the limits and the call spec. Used by `call.ts` and
 * `call-attempt.ts`.
 */
import type { CallCommands, CallSpec, Model } from "../../adapters/claude/types.js";
import { roleSchemas } from "../../core/rules/schemas.js";
import type { Fuse, Role, RunFile } from "../../core/types/types.js";
import type { Ctx } from "../../adapters/run/context.js";

export type CallTarget = { role: "implement"; commands: CallCommands } | { role: Exclude<Role, "implement"> };

export function fuseReached(run: RunFile): boolean {
  const f = run.fuse;
  if (f === "off") return false;
  if ("calls" in f) return run.calls >= f.calls;
  return run.costUsd >= f.usd;
}

export function fuseText(f: Fuse): string {
  if (f === "off") return "off";
  return "calls" in f ? `calls ${f.calls}` : `usd ${f.usd}`;
}

/** Dollars left for `--max-budget-usd`, only with a dollar fuse. */
function budgetLeft(run: RunFile): number | null {
  const f = run.fuse;
  if (f === "off" || !("usd" in f)) return null;
  return Math.max(0, Math.round((f.usd - run.costUsd) * 10_000) / 10_000);
}

/** Q1: the scout's own caps; it never waits longer, or runs more turns, than the shared limits allow. */
const SCOUT_TIMEOUT_MIN = 3;
const SCOUT_MAX_TURNS = 20;

/** The timeout and the turn limit of one call: the scout gets min(shared, its cap); other roles keep the shared limits. */
export function callLimits(cfg: { maxTurns: number; stepTimeoutMin: number }, role: Role): { timeoutMs: number; maxTurns: number } {
  if (role === "scout") {
    return {
      timeoutMs: Math.min(cfg.stepTimeoutMin, SCOUT_TIMEOUT_MIN) * 60_000,
      maxTurns: Math.min(cfg.maxTurns, SCOUT_MAX_TURNS),
    };
  }
  return { timeoutMs: cfg.stepTimeoutMin * 60_000, maxTurns: cfg.maxTurns };
}

export function callSpec(ctx: Ctx, target: CallTarget, model: Model, effort?: string): CallSpec {
  const s = roleSchemas[target.role];
  const base = {
    model,
    maxTurns: callLimits(ctx.cfg, target.role).maxTurns,
    schema: { type: s.type, required: s.required, properties: s.properties },
    budgetUsd: budgetLeft(ctx.run),
  };
  const eff = effort !== undefined ? { effort } : {};
  if (target.role === "implement") return { ...base, role: "implement", commands: target.commands, ...eff };
  // scout1 AC-2: the scout's route has an effort too.
  if (target.role === "scout") return { ...base, role: "scout", ...eff };
  return { ...base, role: target.role };
}
