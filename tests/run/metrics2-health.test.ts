import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { type Cell, METRICS_FORMAT, toCsv } from "../../src/run/reports/metrics/csv.js";
import { HEALTH_COLUMNS, healthTable } from "../../src/run/reports/metrics/health-table.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "health-table-"));
  mkdirSync(join(dir, ".claude", "tmp"), { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const file = (): string => join(dir, ".claude", "tmp", "health.jsonl");
const put = (...lines: string[]): void => writeFileSync(file(), lines.join("\n") + "\n");
const col = (r: readonly Cell[] | undefined, name: string): Cell | undefined => r?.[HEALTH_COLUMNS.indexOf(name)];

describe("health table", () => {
  it("metrics2 AC-8: a new line gives one row per measure, keys sorted, with limit and broke", () => {
    put(
      JSON.stringify({
        at: "2026-12-01T10:00:00Z",
        sha: "abc1234",
        run: "r-1",
        metrics: { newDependencies: 0, maxFileLines: 464, other: null },
        limits: { maxFileLines: 400, newDependencies: 0 },
        broken: ["maxFileLines"],
      }),
    );
    const { rows, skipped } = healthTable(dir);
    expect(skipped).toEqual([]);
    expect(HEALTH_COLUMNS).toEqual(["format", "at", "commit", "run_id", "measure", "value", "limit", "broke"]);
    expect(rows.map((r) => col(r, "measure"))).toEqual(["maxFileLines", "newDependencies", "other"]);
    expect(rows[0]).toEqual([METRICS_FORMAT, "2026-12-01T10:00:00Z", "abc1234", "r-1", "maxFileLines", 464, 400, "yes"]);
    expect(col(rows[1], "broke")).toBe("no");
    expect(col(rows[2], "value")).toBeNull();
    expect(col(rows[2], "limit")).toBeNull();
  });

  it("metrics2 AC-8: an old line without sha, run and limits gives empty cells", () => {
    put('{"at":"2026-11-27T21:12:38Z","branch":"release/0.6","stage":"","metrics":{"maxFileLines":464},"broken":["maxFileLines"]}');
    const { rows } = healthTable(dir);
    expect(rows).toHaveLength(1);
    expect(col(rows[0], "commit")).toBeNull();
    expect(col(rows[0], "run_id")).toBeNull();
    expect(col(rows[0], "limit")).toBeNull();
    expect(col(rows[0], "broke")).toBe("yes");
  });

  it("metrics2 AC-8: broke is empty when broken is not an array; run null is empty", () => {
    put('{"at":"x","run":null,"metrics":{"a":1}}');
    const { rows } = healthTable(dir);
    expect(col(rows[0], "broke")).toBeNull();
    expect(col(rows[0], "run_id")).toBeNull();
  });

  it("metrics2 AC-13: a missing file gives no rows and no skip", () => {
    expect(healthTable(dir)).toEqual({ rows: [], skipped: [] });
  });

  it("metrics2 AC-13: a bad line is skipped with its number; an empty line prints nothing", () => {
    put(
      "not json",
      "",
      "[1]",
      '{"at":"x","metrics":5}',
      '{"at":"x","metrics":null}',
      '{"at":"ok","metrics":{"a":1}}',
    );
    const { rows, skipped } = healthTable(dir);
    expect(skipped).toEqual([
      "skipped: .claude/tmp/health.jsonl:1 — not a health line",
      "skipped: .claude/tmp/health.jsonl:3 — not a health line",
      "skipped: .claude/tmp/health.jsonl:4 — not a health line",
      "skipped: .claude/tmp/health.jsonl:5 — not a health line",
    ]);
    expect(rows).toHaveLength(1);
  });

  it("metrics2 AC-13: a source that cannot be read gives one skipped line", () => {
    mkdirSync(file());
    const { rows, skipped } = healthTable(dir);
    expect(rows).toEqual([]);
    expect(skipped).toEqual(["skipped: .claude/tmp/health.jsonl — cannot read"]);
  });

  it("metrics2 AC-15: control characters in free text become ? and the CSV is quoted", () => {
    put(JSON.stringify({ at: "a,b", sha: "x\u001b[31m", metrics: { 'm"q': 1 } }));
    const { rows } = healthTable(dir);
    expect(col(rows[0], "commit")).toBe("x?[31m");
    const csv = toCsv(HEALTH_COLUMNS, rows);
    expect(csv).toContain('"a,b"');
    expect(csv).toContain('"m""q"');
    expect(csv).toContain("x?[31m");
  });
});
