/**
 * The `defects.csv` table (spec metrics2, AC-7, AC-13, AC-15). One row per defect row of the first table of
 * `docs/defects.md` (the table whose header starts `| # | Date |`). Later tables give no rows. Read-only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { clean } from "../stats/format.js";
import { type Cell, METRICS_FORMAT } from "./csv.js";

export const DEFECTS_COLUMNS: readonly string[] = ["format", "number", "date", "cause", "class", "guarded", "release", "escaped"];

/** The format version of `defects.csv`: 2 since the `escaped` column (factory numbers); the other tables stay at `METRICS_FORMAT`. */
export const DEFECTS_FORMAT = METRICS_FORMAT + 1;

export interface DefectsTable {
  rows: Cell[][];
  skipped: string[];
}

const DEFECTS_REL = "docs/defects.md";
const CELLS = 9;

/** The cells of a table line: split on `|`, trimmed, without the empty edges before the first and after the last bar. */
function cellsOf(line: string): string[] {
  const parts = line.trim().split("|").map((c) => c.trim());
  if (parts[0] === "") parts.shift();
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

const isHeader = (line: string): boolean => /^\|\s*#\s*\|\s*Date\s*\|/.test(line.trim());
const isSeparator = (line: string): boolean => /^\|[\s|:-]+$/.test(line.trim()) && line.includes("-");

/**
 * The version at the start of `Closed by`: `0.4.1 \`ed2c760\`` and `0.5.4: …` -> the version; a cell that does not
 * start with one (`hotfix 0.4.4 …`, `spec …`) gives an empty cell.
 */
function releaseOf(closedBy: string): Cell {
  const m = /^(\d+\.\d+\.\d+)(?![\w.])/.exec(closedBy);
  return m?.[1] ? clean(m[1]) : null;
}

/** Rows sorted by number, then file order. */
export function defectsTable(projectDir: string): DefectsTable {
  let raw: string;
  try {
    raw = readFileSync(join(projectDir, DEFECTS_REL), "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return { rows: [], skipped: code === "ENOENT" || code === "ENOTDIR" ? [] : [`skipped: ${DEFECTS_REL} — cannot read`] };
  }
  const found: { n: number; order: number; row: Cell[] }[] = [];
  const skipped: string[] = [];
  let inTable = false;
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!inTable) {
      if (isHeader(line)) inTable = true;
      continue;
    }
    if (!line.trim().startsWith("|")) break;
    if (isSeparator(line)) continue;
    const cells = cellsOf(line);
    const num = cells[0] ?? "";
    if (cells.length !== CELLS || !/^\d+$/.test(num)) {
      skipped.push(`skipped: ${DEFECTS_REL}:${i + 1} — not a defect row`);
      continue;
    }
    const n = Number(num);
    const cls = (cells[4] ?? "").split(/\s+/)[0] ?? "";
    found.push({
      n,
      order: i,
      row: [
        DEFECTS_FORMAT,
        n,
        clean(cells[1] ?? ""),
        clean(cells[5] ?? ""),
        clean(cls),
        /^yes/.test(cells[8] ?? "") ? "yes" : "no",
        releaseOf(cells[7] ?? ""),
        /^yes/.test(cells[6] ?? "") ? "yes" : "no",
      ],
    });
  }
  found.sort((a, b) => a.n - b.n || a.order - b.order);
  return { rows: found.map((f) => f.row), skipped };
}
