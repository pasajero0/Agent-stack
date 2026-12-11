/**
 * Work minutes per committed task by task size, over the runs of the norm. A measure only: nothing in the driver
 * reads it. Read-only.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { isRecord } from "../../../utils/is-record.js";
import { entrySeconds, stepTask } from "../metrics/steps-table.js";
import { planPath } from "../../core/config/plan-path.js";
import { parseCell } from "../../core/config/routing.js";
import type { DriverTargets } from "../../core/config/targets.js";
import { TIERS } from "../../../shared/routing-check.js";
import { hasTaskCommit } from "../../core/rules/task-ids.js";
import type { RunFile, Tier } from "../../core/types/types.js";
import type { RunStats } from "./collect.js";
import { quantile } from "./norm.js";

/** The work minutes of each committed task, by its size. */
export type SizeMinutes = Record<Tier | "unknown", number[]>;

export interface SizeValue {
  tasks: number;
  /** null with 0 tasks. */
  medianMin: number | null;
}

interface SizeTarget extends SizeValue {
  targetMin: number;
  verdict: "ok" | "above target" | null;
}

type SizeTime = Record<Tier, SizeTarget> & { unknown: SizeValue };

/** The tier of each sub-task in the stage's plan on disk; empty when there is no readable plan. */
function planTiers(projectDir: string, stage: string | null): Map<string, Tier> {
  const tiers = new Map<string, Tier>();
  // The stage names one folder: a run file must not lead the read elsewhere.
  if (stage === null || stage === ".." || basename(stage) !== stage) return tiers;
  let plan: unknown;
  try {
    plan = JSON.parse(readFileSync(planPath(projectDir, stage), "utf8"));
  } catch {
    return tiers;
  }
  if (!isRecord(plan) || !Array.isArray(plan.tasks)) return tiers;
  for (const t of plan.tasks) {
    if (!isRecord(t) || typeof t.id !== "string") continue;
    const tier = TIERS.find((s) => s === t.tier);
    if (tier !== undefined) tiers.set(t.id, tier);
  }
  return tiers;
}

/** A task run: the run's cell for each of its tasks. A story: the plan's tier of the sub-task (a fix has none). */
function sizeOf(projectDir: string, run: RunFile): (id: string) => Tier | "unknown" {
  if (run.mode === "task") {
    const tier = parseCell(run.cell)?.tier ?? "unknown";
    return () => tier;
  }
  const tiers = planTiers(projectDir, run.stage);
  return (id) => tiers.get(id) ?? "unknown";
}

/** A task's work time is that of its own step entries; a task with none has no known time and is left out. */
export function buildSizeMinutes(projectDir: string, window: readonly RunStats[]): SizeMinutes {
  const out: SizeMinutes = { S: [], M: [], L: [], unknown: [] };
  for (const { run } of window) {
    const size = sizeOf(projectDir, run);
    for (const t of run.tasks) {
      if (!hasTaskCommit(t)) continue;
      const entries = (run.steps ?? []).filter((s) => stepTask(s.step) === t.id);
      if (entries.length === 0) continue;
      out[size(t.id)].push(entries.reduce((sum, s) => sum + (entrySeconds(run, s) ?? 0), 0) / 60);
    }
  }
  return out;
}

function value(minutes: number[]): SizeValue {
  const sorted = [...minutes].sort((a, b) => a - b);
  return { tasks: sorted.length, medianMin: sorted.length === 0 ? null : quantile(sorted, 0.5) };
}

/** Compares the exact median with the target of its size. */
export function sizeTime(minutes: SizeMinutes, targets: DriverTargets): SizeTime {
  const of = (size: Tier): SizeTarget => {
    const v = value(minutes[size]);
    const targetMin = targets[`workMinPerTask${size}`];
    return { ...v, targetMin, verdict: v.medianMin === null ? null : v.medianMin <= targetMin ? "ok" : "above target" };
  };
  return { S: of("S"), M: of("M"), L: of("L"), unknown: value(minutes.unknown) };
}
