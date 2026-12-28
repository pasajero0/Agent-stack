/** The table of the planted measure: rows from the records, and the printed lines. Pure. */

import { DEFECT_TYPES } from "./list.js";
import { mcnemar, wilson } from "./stats.js";
import { CAUGHT_BY_TESTS, TESTS_OUTCOMES } from "./types.js";
import type { CallRecord, ConditionCounts, DefectRecord, Share, TableRow } from "./types.js";

const caughtByTests = (r: DefectRecord): boolean => CAUGHT_BY_TESTS.some((o) => o === r.tests?.outcome);

const answered = (c: CallRecord | undefined): c is CallRecord => c !== undefined && c.outcome !== "no answer";

/** Answer A8: shares are over answered calls; a `no answer` call counts only in `noAnswer`. */
function condition(calls: (CallRecord | undefined)[]): ConditionCounts {
  const ok = calls.filter(answered);
  return {
    blocks: { k: ok.filter((c) => c.outcome === "caught").length, n: ok.length },
    named: { k: ok.filter((c) => c.outcome === "caught" || c.outcome === "named").length, n: ok.length },
    noAnswer: calls.filter((c) => c !== undefined && c.outcome === "no answer").length,
  };
}

function row(type: string, records: readonly DefectRecord[]): TableRow {
  // The tests share leaves out stale entries, and defects that a red clean check kept from being planted.
  const run = records.filter((r) => r.stale !== true && r.tests !== undefined && r.tests.outcome !== "baseline red");
  return {
    type,
    testsCaught: { k: run.filter(caughtByTests).length, n: run.length },
    relatedOnly: run.filter((r) => r.tests?.outcome === "related only").length,
    report: condition(records.map((r) => r.report)),
    noReport: condition(records.map((r) => r.noReport)),
  };
}

/** One row for each of the six types, then the total. */
export function buildRows(records: readonly DefectRecord[]): TableRow[] {
  return [...DEFECT_TYPES.map((t) => row(t, records.filter((r) => r.type === t))), row("total", records)];
}

const sh = (s: Share): string => `${s.k}/${s.n}`;
const pct = (x: number): string => x.toFixed(2);
const withInterval = (s: Share): string => {
  if (s.n === 0) return sh(s);
  const w = wilson(s.k, s.n);
  return `${sh(s)} ${pct(w.share)} [${pct(w.low)}–${pct(w.high)}]`;
};

/** Seconds as `h:mm:ss`. */
function formatDuration(totalSec: number): string {
  const t = Math.max(0, Math.round(totalSec));
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${Math.floor(t / 3600)}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
}

export interface TableMeta {
  costUsd: number;
  durationSec: number;
  commit: string;
  version: string;
}

const WIDTHS = [15, 9, 9, 8, 7, 9, 8, 7, 0];

function cells(values: string[]): string {
  return values
    .map((v, i) => (i < WIDTHS.length - 1 ? v.padEnd(WIDTHS[i] ?? 0) : v))
    .join("")
    .trimEnd();
}

/** The printed lines of the table, in the form of the Contract of the spec. */
export function tableLines(records: readonly DefectRecord[], meta: TableMeta): string[] {
  const rows = buildRows(records);
  const counts = (c: ConditionCounts): string[] => [sh(c.blocks), sh(c.named), String(c.noAnswer)];
  const out = [
    `${"type".padEnd(15)}${"tests".padEnd(9)}${"related".padEnd(9)}${"reviewer, report".padEnd(24)}reviewer, no report`,
    cells(["", "caught", "only", "blocks", "named", "no ans.", "blocks", "named", "no ans."]),
  ];
  for (const r of rows.slice(0, -1)) {
    out.push(cells([r.type, sh(r.testsCaught), String(r.relatedOnly), ...counts(r.report), ...counts(r.noReport)]));
  }
  const total = rows[rows.length - 1];
  if (total === undefined) return out;
  out.push(
    `${"total".padEnd(15)}${[total.testsCaught, total.report.blocks, total.noReport.blocks].map(withInterval).join(" · ")}`,
  );
  out.push(checksLine(records));
  out.push(pairedLine(records));
  const sum = (k: "report" | "noReport"): number => records.reduce((a, r) => a + (r[k]?.otherCritical ?? 0), 0);
  out.push(`other critical findings: ${sum("report")} with the report, ${sum("noReport")} without`);
  const stale = records.filter((r) => r.stale === true).map((r) => r.id);
  const staleText = stale.length === 0 ? "stale: 0" : `stale: ${stale.length} (${stale.join(", ")})`;
  out.push(
    [staleText, `$${meta.costUsd.toFixed(2)}`, formatDuration(meta.durationSec), `commit ${meta.commit}`, `agent-stack ${meta.version}`].join(" · "),
  );
  return out;
}

function checksLine(records: readonly DefectRecord[]): string {
  const live = records.filter((r) => r.stale !== true);
  const n = (o: string): number => live.filter((r) => r.tests?.outcome === o).length;
  // `baseline red` is shown only when there is one.
  const shown = TESTS_OUTCOMES.filter((o) => o !== "baseline red" || n(o) > 0);
  const parts = shown.map((o) => `${o} ${n(o)}`);
  return `tests by check: ${parts.join(" · ")}`;
}

function pairedLine(records: readonly DefectRecord[]): string {
  const both = records.filter((r) => answered(r.report) && answered(r.noReport));
  const b = both.filter((r) => r.report?.outcome === "caught" && r.noReport?.outcome !== "caught").length;
  const c = both.filter((r) => r.noReport?.outcome === "caught" && r.report?.outcome !== "caught").length;
  const p = mcnemar(b, c);
  const verdict = p < 0.05 ? "difference shown" : "no difference shown";
  return `paired: caught only with the report ${b}, only without ${c}, McNemar p ${pct(p)}: ${verdict}`;
}
