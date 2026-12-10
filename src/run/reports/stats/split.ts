/** Time and cost of the window runs by step kind, and rework (spec slo1, AC-6, AC-7, AC-12, AC-13). Read-only. */
import { join } from "node:path";
import { times } from "../../core/rules/time.js";
import { listCalls, readCallValues, stepLinks } from "../metrics/steps-table.js";
import { runDir } from "../../core/run-file/store.js";
import { isFixId } from "../../core/rules/task-ids.js";
import type { RunFile } from "../../core/types/types.js";
import type { RunStats } from "./collect.js";

export const STEP_KINDS = ["spec", "plan", "implement", "checks", "base-check", "review", "other"] as const;
type SplitKind = (typeof STEP_KINDS)[number];

interface SplitKindValue {
  workSec: number;
  /** Null when every window run has an unknown split. */
  costUsd: number | null;
}

interface SloSplit {
  byKind: Record<SplitKind, SplitKindValue>;
  /** Known cost of calls on a gate entry or with no link; null when every window run is unknown. */
  notLinkedCostUsd: number | null;
  /** Calls 1..calls with unknown cost, over runs without an unknown split. */
  costUnknownCalls: number;
  runsUnknownSplit: number;
}

interface SloRework {
  workSec: number;
  /** Share of the work time of runs with steps; null when nothing to divide. */
  workShare: number | null;
  costUsd: number | null;
  /** Share of the cost linked to step kinds; null when nothing to divide. */
  costShare: number | null;
}

const TASK_STEP = /^(implement|checks|review|related|commit):(.+)$/;

/** The step kind of a step id; null for a gate entry (m9). */
function stepKind(step: string): SplitKind | null {
  if (step.startsWith("gate:")) return null;
  const name = step.split(":")[0] as string;
  // The related step is check time, so the split stays comparable with runs that had it inside the checks.
  const head = name === "related" ? "checks" : name;
  return (STEP_KINDS as readonly string[]).includes(head) && head !== "other" ? (head as SplitKind) : "other";
}

/** Per entry: true when it is rework (D5). */
function reworkFlags(steps: RunFile["steps"]): boolean[] {
  const seen = new Map<string, number>();
  return steps.map((s) => {
    const m = TASK_STEP.exec(s.step);
    if (!m) return false;
    const id = m[2] as string;
    if (isFixId(id)) return true;
    if (m[1] !== "implement") return (seen.get(id) ?? 0) >= 2;
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    return n >= 2;
  });
}

/** Seconds of an entry by the stats1 AC-6 rule: an open entry counts 0. */
function entrySec(run: RunFile, e: RunFile["steps"][number]): number {
  if (e.end === null) return 0;
  const t = times({ ...run, steps: [e] });
  return t.workSec + t.waitSec;
}

export function buildSplit(projectDir: string, window: readonly RunStats[]): { split: SloSplit; rework: SloRework } {
  const sec = {} as Record<SplitKind, number>;
  const cost = {} as Record<SplitKind, number>;
  for (const k of STEP_KINDS) {
    sec[k] = 0;
    cost[k] = 0;
  }
  let notLinked = 0;
  let unknownCalls = 0;
  let unknownRuns = 0;
  let knownRuns = 0;
  let workTotal = 0;
  let reworkSec = 0;
  let reworkCost = 0;

  for (const r of window) {
    const run = r.run;
    const steps = run.steps ?? [];
    if (steps.length === 0) {
      unknownRuns++;
      continue;
    }
    const flags = reworkFlags(steps);
    steps.forEach((s, i) => {
      const k = stepKind(s.step);
      if (k === null) return;
      const d = entrySec(run, s);
      sec[k] += d;
      workTotal += d;
      if (flags[i]) reworkSec += d;
    });

    const dir = runDir(projectDir, run.id);
    const links = stepLinks(dir, steps);
    if (links === null) {
      unknownRuns++;
      continue;
    }
    knownRuns++;
    const files = listCalls(dir);
    const value = (n: number): number | null => {
      const names = files.get(n);
      if (names === undefined || names.length !== 1) return null;
      return readCallValues(join(dir, "calls", names[0] as string)).cost;
    };
    const inKind = new Set<number>();
    steps.forEach((s, i) => {
      const k = stepKind(s.step);
      if (k === null) return;
      for (const n of links.linked[i] ?? []) {
        inKind.add(n);
        const c = value(n);
        if (c === null) continue;
        cost[k] += c;
        if (flags[i]) reworkCost += c;
      }
    });
    const seenUnknown = new Set<number>();
    const unknown = (n: number): void => {
      if (n >= 1 && n <= run.calls && !seenUnknown.has(n)) {
        seenUnknown.add(n);
        unknownCalls++;
      }
    };
    for (const n of inKind) if (value(n) === null) unknown(n);
    // Calls linked only to gate entries, and calls with no link.
    const gateOnly = new Set<number>();
    steps.forEach((s, i) => {
      if (stepKind(s.step) === null) for (const n of links.linked[i] ?? []) if (!inKind.has(n)) gateOnly.add(n);
    });
    for (let n = 1; n <= run.calls; n++) {
      if (inKind.has(n)) continue;
      const c = value(n);
      if (c === null) unknown(n);
      else notLinked += c;
    }
    for (const n of gateOnly) {
      if (n >= 1 && n <= run.calls) continue; // counted by the loop above
      const c = value(n);
      if (c !== null) notLinked += c;
    }
  }

  const allUnknown = knownRuns === 0;
  const byKind = {} as Record<SplitKind, SplitKindValue>;
  let linkedCost = 0;
  for (const k of STEP_KINDS) {
    byKind[k] = { workSec: sec[k], costUsd: allUnknown ? null : cost[k] };
    linkedCost += cost[k];
  }
  return {
    split: {
      byKind,
      notLinkedCostUsd: allUnknown ? null : notLinked,
      costUnknownCalls: unknownCalls,
      runsUnknownSplit: unknownRuns,
    },
    rework: {
      workSec: reworkSec,
      workShare: workTotal === 0 ? null : reworkSec / workTotal,
      costUsd: allUnknown ? null : reworkCost,
      costShare: allUnknown || linkedCost === 0 ? null : reworkCost / linkedCost,
    },
  };
}
