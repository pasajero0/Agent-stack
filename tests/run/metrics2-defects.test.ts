import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { type Cell, METRICS_FORMAT, toCsv } from "../../src/run/reports/metrics/csv.js";
import { DEFECTS_COLUMNS, defectsTable } from "../../src/run/reports/metrics/defects-table.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** A small RFC 4180 reader. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  return rows;
}

const col = (r: readonly Cell[] | undefined, name: string): Cell | undefined => r?.[DEFECTS_COLUMNS.indexOf(name)];

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics2-defects-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const HEAD = "| # | Date | Defect | Found by | Class | Cause | Escaped? | Closed by | Test |\n|---|---|---|---|---|---|---|---|---|\n";
const row = (n: string, date: string, cls: string, cause: string, closed: string, test: string): string =>
  `| ${n} | ${date} | text | audit | ${cls} | ${cause} | no | ${closed} | ${test} |\n`;

function put(body: string): void {
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, "docs", "defects.md"), body);
}

describe("defects table", () => {
  it("metrics2 AC-7: columns, release, class, guarded and date as written", () => {
    put(
      `# Defect log\n\n${HEAD}` +
        row("1", "19/11", "design", "c-one", "0.4.1 `ed2c760`", "yes") +
        row("15", "20/11", "dup (step number in two places)", "c-two", "hotfix 0.4.4 `19d7190`", "yes (text)") +
        row("7", "20/11", "design", "c-three", "spec `37ad384`", "—") +
        row("6", "20/11", "env (was design: test infra)", "c-four", "0.4.2 `32b71bb`, `9a9ff08`", "—"),
    );
    const t = defectsTable(dir);
    expect(DEFECTS_COLUMNS).toEqual(["format", "number", "date", "cause", "class", "guarded", "release", "escaped"]);
    expect(t.skipped).toEqual([]);
    expect(t.rows).toEqual([
      [METRICS_FORMAT, 1, "19/11", "c-one", "design", "yes", "0.4.1", "no"],
      [METRICS_FORMAT, 6, "20/11", "c-four", "env", "no", "0.4.2", "no"],
      [METRICS_FORMAT, 7, "20/11", "c-three", "design", "no", null, "no"],
      [METRICS_FORMAT, 15, "20/11", "c-two", "dup", "yes", null, "no"],
    ]);
  });

  it("metrics2 AC-7: later tables give no rows", () => {
    put(`${HEAD}${row("1", "19/11", "env", "c", "0.4.1 \`a\`", "yes")}\n## Summary\n\n| Class | Count |\n|---|---|\n| env | 1 |\n\n| # | Date | x |\n|---|---|---|\n| 2 | 1/1 | y |\n`);
    const t = defectsTable(dir);
    expect(t.rows.map((r) => r[1])).toEqual([1]);
    expect(t.skipped).toEqual([]);
  });

  it("metrics2 AC-7: the release is the version at the start of Closed by, also before a colon", () => {
    put(
      HEAD +
        row("1", "1/1", "design", "c", "0.5.4: when a check ends", "yes") +
        row("2", "1/1", "design", "c", "0.6.0 (watch1): the driver", "yes") +
        row("3", "1/1", "design", "c", "0.4.10 `abc1234`", "yes") +
        row("4", "1/1", "design", "c", "fixed in 0.4.8 (effort1)", "yes") +
        row("5", "1/1", "design", "c", "`0.4.2 tests`, 0.4.3 `4ba545e`", "yes") +
        row("6", "1/1", "design", "c", "open", "yes"),
    );
    expect(defectsTable(dir).rows.map((r) => col(r, "release"))).toEqual(["0.5.4", "0.6.0", "0.4.10", null, null, null]);
  });

  it("metrics2 AC-7: the real docs/defects.md gives one row per defect row, none from the later tables", () => {
    mkdirSync(join(dir, "docs"), { recursive: true });
    copyFileSync(join(repoRoot, "docs", "defects.md"), join(dir, "docs", "defects.md"));
    const t = defectsTable(dir);
    expect(t.skipped).toEqual([]);
    const numbers = t.rows.map((r) => col(r, "number"));
    // The Summary and the env-class tables would repeat numbers (6, 43, …) or add rows: the log runs 1..N once.
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    expect(numbers.length).toBeGreaterThanOrEqual(101);
    const byNo = (n: number): readonly Cell[] | undefined => t.rows.find((r) => col(r, "number") === n);
    expect(col(byNo(1), "release")).toBe("0.4.1");
    expect(col(byNo(1), "date")).toBe("19/11");
    expect(col(byNo(15), "release")).toBeNull();
    expect(col(byNo(7), "release")).toBeNull();
    expect(col(byNo(6), "class")).toBe("env");
    expect(col(byNo(9), "guarded")).toBe("yes");
    expect(col(byNo(4), "guarded")).toBe("no");
    expect(col(byNo(49), "release")).toBe("0.5.4");
    expect(col(byNo(1), "cause")).toBe("dependency-change-unguarded");
  });

  it("metrics2 AC-7: equal numbers keep file order", () => {
    put(HEAD + row("2", "1/1", "env", "first", "—", "no") + row("2", "1/1", "env", "second", "—", "no"));
    expect(defectsTable(dir).rows.map((r) => r[3])).toEqual(["first", "second"]);
  });

  it("metrics2 AC-13: a missing file gives no rows and the header only", () => {
    expect(defectsTable(dir)).toEqual({ rows: [], skipped: [] });
    expect(toCsv(DEFECTS_COLUMNS, [])).toBe(`${DEFECTS_COLUMNS.join(",")}\n`);
  });

  it("metrics2 AC-13: a bad row is skipped with its line number; other rows stay", () => {
    put(HEAD + row("1", "1/1", "env", "c", "—", "no") + "| 2 | 1/1 | short |\n" + row("x", "1/1", "env", "c", "—", "no") + row("3", "1/1", "env", "c", "—", "no"));
    const t = defectsTable(dir);
    expect(t.rows.map((r) => r[1])).toEqual([1, 3]);
    expect(t.skipped).toEqual([
      "skipped: docs/defects.md:4 — not a defect row",
      "skipped: docs/defects.md:5 — not a defect row",
    ]);
  });

  it("metrics2 AC-13: a file that cannot be read is skipped", () => {
    mkdirSync(join(dir, "docs", "defects.md"), { recursive: true });
    expect(defectsTable(dir)).toEqual({ rows: [], skipped: ["skipped: docs/defects.md — cannot read"] });
  });

  it("metrics2 AC-15: an ANSI colour code in a cause comes back as ?[31m", () => {
    put(HEAD + row("1", "1/1", "env", "\u001b[31mred", "—", "no"));
    const t = defectsTable(dir);
    expect(t.rows[0]?.[3]).toBe("?[31mred");
    const csv = toCsv(DEFECTS_COLUMNS, t.rows);
    expect(csv).not.toContain("\u001b");
    expect(parseCsv(csv)[1]?.[DEFECTS_COLUMNS.indexOf("cause")]).toBe("?[31mred");
  });

  it("metrics2 AC-15: cause, class and date with a comma, a quote, a CR and ANSI round-trip through a CSV reader", () => {
    put(HEAD + row("1", '1/1,"x"', 'env,"a"\u001b[0m', 'cause, "q"\u001b[31mred\rend', "0.4.1 `a`", "yes"));
    const t = defectsTable(dir);
    expect(t.skipped).toEqual([]);
    const parsed = parseCsv(toCsv(DEFECTS_COLUMNS, t.rows));
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual([...DEFECTS_COLUMNS]);
    const line = parsed[1] as string[];
    expect(line).toHaveLength(DEFECTS_COLUMNS.length);
    expect(line[DEFECTS_COLUMNS.indexOf("cause")]).toBe('cause, "q"?[31mred?end');
    expect(line[DEFECTS_COLUMNS.indexOf("class")]).toBe('env,"a"?[0m');
    expect(line[DEFECTS_COLUMNS.indexOf("date")]).toBe('1/1,"x"');
    expect(line[DEFECTS_COLUMNS.indexOf("release")]).toBe("0.4.1");
  });
});
