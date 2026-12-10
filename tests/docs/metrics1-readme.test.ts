import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { METRICS_FORMAT } from "../../src/run/reports/metrics/csv.js";
import { RUNS_COLUMNS } from "../../src/run/reports/metrics/runs-table.js";
import { STEPS_COLUMNS } from "../../src/run/reports/metrics/steps-table.js";
import { STOPS_COLUMNS } from "../../src/run/reports/metrics/stops-table.js";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");

/** The text from `start` up to the next `## ` heading (or to the end). */
const section = (text: string, start: string): string => {
  const i = text.indexOf(start);
  expect(i, `missing: ${start}`).toBeGreaterThanOrEqual(0);
  const j = text.indexOf("\n## ", i + start.length);
  return j === -1 ? text.slice(i) : text.slice(i, j);
};

/** The table row (or list line) of the section that names the column in backticks, with its meaning. */
const lineOf = (text: string, column: string): string | undefined =>
  text.split("\n").find((l) => l.includes(`\`${column}\``) && /^\s*(\||-)/.test(l));

describe("metrics1 docs", () => {
  const readme = read("docs/metrics/README.md");
  const tables: [string, string, readonly string[]][] = [
    ["runs.csv", "## `runs.csv`", RUNS_COLUMNS],
    ["steps.csv", "## `steps.csv`", STEPS_COLUMNS],
    ["stops.csv", "## `stops.csv`", STOPS_COLUMNS],
  ];

  for (const [file, heading, columns] of tables) {
    it(`metrics1 AC-6: README names ${file} and each of its columns with a meaning`, () => {
      expect(readme).toContain(file);
      const part = section(readme, heading);
      for (const c of columns) {
        const line = lineOf(part, c);
        expect(line, `${file}: column ${c}`).toBeDefined();
        // A meaning: some text after the column name.
        expect((line as string).replace(/`[^`]*`/g, "").replace(/[|\-\s]/g, "").length, `${file}: ${c}`).toBeGreaterThan(3);
      }
    });
  }

  it("metrics1 AC-6: README has the format version rule and the empty-cell rule", () => {
    const flat = readme.replace(/\s+/g, " ");
    expect(flat).toContain(`\`format\` (now \`${METRICS_FORMAT}\`)`);
    expect(flat).toContain("only added at the end");
    expect(flat).toContain("empty cell");
    expect(flat).toContain("never 0");
  });

  it("metrics1 AC-6: README says what raises the format version, as the spec term does", () => {
    const flat = readme.replace(/\s+/g, " ").toLowerCase();
    expect(flat).toContain("a removed, renamed or reordered column, or a changed meaning, raises it");
  });

  it("metrics1 AC-6: README names both commands", () => {
    expect(readme).toContain("agent-stack metrics [--out <dir>]");
    expect(readme).toContain("agent-stack metrics archive <version>");
  });

  it("metrics1 AC-6: README has the archive rules", () => {
    const flat = section(readme, "## Run archive").replace(/\s+/g, " ");
    expect(flat).toContain("<repo>");
    expect(flat).toContain("<tmp>");
    expect(flat).toContain("only new run folders");
    for (const kind of ["home path", "api key", "github token", "private key", "e-mail"]) {
      expect(flat, kind).toContain(`\`${kind}\``);
    }
    expect(flat).toContain("example.com");
    expect(flat).toContain("noreply@anthropic.com");
    expect(flat).toContain("no override");
  });
});
