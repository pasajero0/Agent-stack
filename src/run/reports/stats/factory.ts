/**
 * The Factory block of `run --stats`: three numbers of the owner's load (share without a human, defects after merge,
 * owner minutes per change). Pure: gate rows come from the metrics table, defect rows from `defectsTable`.
 */
import { DEFECTS_COLUMNS } from "../metrics/defects-table.js";
import { GATES_COLUMNS, gatesRows } from "../metrics/gates-table.js";
import type { Cell } from "../metrics/csv.js";
import { RUN_MODES } from "../../core/config/lists.js";
import { hasTaskCommit } from "../../core/rules/task-ids.js";
import type { RunStats } from "./collect.js";
import { windowRuns } from "./slo.js";

interface Factory {
  /** The runs the gate numbers cover: the window of each mode (the SLO window), joined. */
  window: { runs: number; from: string | null; to: string | null };
  /** Gate answers of the window whose ground is not human; share null with no answers. */
  withoutHuman: { answers: number; nonHuman: number; share: number | null };
  /** Window runs with no human-ground answer; share null with no runs. */
  runsWithoutHuman: { runs: number; withoutHuman: number; share: number | null };
  /** Defects of `docs/defects.md` with `escaped` yes, per release; `total` null when the table has no rows. */
  escaped: { total: number | null; byRelease: Record<string, number> };
  /** Owner minutes per committed task; `minutes` null with no committed task. */
  ownerMinPerChange: { minutes: number | null; waitSec: number; committed: number };
}

const NO_RELEASE = "no release";

const at = (name: string): number => GATES_COLUMNS.indexOf(name);
const defectAt = (name: string): number => DEFECTS_COLUMNS.indexOf(name);

/** An answer with no ground counts as human. */
const isHuman = (row: readonly Cell[]): boolean => {
  const ground = row[at("ground")];
  return ground === null || ground === undefined || ground === "" || ground === "human";
};

export function buildFactory(runs: readonly RunStats[], defects: readonly (readonly Cell[])[]): Factory {
  const counted = RUN_MODES.flatMap((m) => windowRuns([...runs], m))
    .sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0));

  let nonHuman = 0;
  let answers = 0;
  let humanWaitSec = 0;
  let runsWithoutHuman = 0;
  for (const r of counted) {
    const rows = gatesRows([r]);
    let hasHuman = false;
    for (const row of rows) {
      answers++;
      if (!isHuman(row)) {
        nonHuman++;
        continue;
      }
      hasHuman = true;
      const w = row[at("wait_sec")];
      if (typeof w === "number") humanWaitSec += w;
    }
    if (!hasHuman) runsWithoutHuman++;
  }

  const byRelease: Record<string, number> = {};
  let total = 0;
  for (const d of defects) {
    if (d[defectAt("escaped")] !== "yes") continue;
    const rel = d[defectAt("release")];
    const key = typeof rel === "string" && rel !== "" ? rel : NO_RELEASE;
    byRelease[key] = (byRelease[key] ?? 0) + 1;
    total++;
  }

  const committed = counted.reduce((n, r) => n + r.run.tasks.filter(hasTaskCommit).length, 0);
  return {
    window: { runs: counted.length, from: counted[0]?.run.id ?? null, to: counted[counted.length - 1]?.run.id ?? null },
    withoutHuman: { answers, nonHuman, share: answers === 0 ? null : nonHuman / answers },
    runsWithoutHuman: { runs: counted.length, withoutHuman: runsWithoutHuman, share: counted.length === 0 ? null : runsWithoutHuman / counted.length },
    escaped: { total: defects.length === 0 ? null : total, byRelease },
    ownerMinPerChange: { minutes: committed === 0 ? null : humanWaitSec / 60 / committed, waitSec: humanWaitSec, committed },
  };
}

const NO_DATA = "no data";

/** Release names by version, number by number (0.6.10 after 0.6.9); "no release" last. */
function compareRelease(x: string, y: string): number {
  if (x === NO_RELEASE || y === NO_RELEASE) return x === y ? 0 : x === NO_RELEASE ? 1 : -1;
  const px = x.split(".").map((s) => Number.parseInt(s, 10) || 0);
  const py = y.split(".").map((s) => Number.parseInt(s, 10) || 0);
  for (let i = 0; i < Math.max(px.length, py.length); i++) {
    const d = (px[i] ?? 0) - (py[i] ?? 0);
    if (d !== 0) return d;
  }
  return x < y ? -1 : x > y ? 1 : 0;
}
const pct = (x: number): string => `${Math.round(x * 100)}%`;

/** The block lines: head, then one line per number. */
export function factoryLines(f: Factory): string[] {
  const w = f.window;
  const head = w.runs === 0 ? "Factory · no runs in the window" : `Factory · ${w.runs} ${w.runs === 1 ? "run" : "runs"} (${w.from} to ${w.to})`;
  const a = f.withoutHuman;
  const r = f.runsWithoutHuman;
  // Each share is formatted on its own: a known runs share shows when the answers have no data, and the other way round.
  const answersPart = a.share === null ? "answers: no data" : `${pct(a.share)} of answers (${a.nonHuman}/${a.answers})`;
  const runsPart = r.share === null ? "runs: no data" : `${pct(r.share)} of runs without a human answer (${r.withoutHuman}/${r.runs})`;
  const share = a.share === null && r.share === null ? NO_DATA : `${answersPart} · ${runsPart}`;
  const e = f.escaped;
  const rel = Object.entries(e.byRelease)
    .sort(([x], [y]) => compareRelease(x, y))
    .map(([k, n]) => `${k} ${n}`);
  const escaped = e.total === null ? NO_DATA : `${e.total}${rel.length > 0 ? ` — ${rel.join(" · ")}` : ""}`;
  const o = f.ownerMinPerChange;
  const owner = o.minutes === null ? NO_DATA : `${o.minutes.toFixed(1)} min (${o.committed} committed ${o.committed === 1 ? "task" : "tasks"})`;
  return [head, `  share without a human: ${share}`, `  defects after merge (all releases): ${escaped}`, `  owner minutes per change: ${owner}`];
}
