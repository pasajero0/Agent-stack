/** CSV writing for `agent-stack metrics` (spec metrics1, AC-2, AC-13). Pure. */

/** The format version: the first column of every row. A new column at the end does not change it (m8). */
export const METRICS_FORMAT = 1;

export type Cell = string | number | null;

/** RFC 4180: a cell with a comma, a quote, a CR or an LF is put in quotes; each quote is doubled. */
export function csvCell(value: Cell): string {
  if (value === null) return "";
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Cost in USD as the CSV writes it. */
export const costCell = (usd: number): string => usd.toFixed(6);

export const csvLine = (cells: readonly Cell[]): string => cells.map(csvCell).join(",");

/** Header row, then data rows; every line ends with `\n`. */
export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return [header, ...rows].map((r) => `${csvLine(r)}\n`).join("");
}
