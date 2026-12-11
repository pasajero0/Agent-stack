import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CALLS_COLUMNS } from "../../src/run/reports/metrics/calls-table.js";
import { DEFECTS_COLUMNS } from "../../src/run/reports/metrics/defects-table.js";
import { EVALS_COLUMNS } from "../../src/run/reports/metrics/evals-table.js";
import { GATES_COLUMNS } from "../../src/run/reports/metrics/gates-table.js";
import { HEALTH_COLUMNS } from "../../src/run/reports/metrics/health-table.js";
import { RUNS_COLUMNS } from "../../src/run/reports/metrics/runs-table.js";
import { TASKS_COLUMNS } from "../../src/run/reports/metrics/tasks-table.js";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");

const FILES = ["runs.csv", "steps.csv", "stops.csv", "gates.csv", "calls.csv", "evals.csv", "defects.csv", "health.csv", "tasks.csv"];

/** The text from `start` up to the next `## ` heading (or to the end). */
const section = (text: string, start: string): string => {
  const i = text.indexOf(start);
  expect(i, `missing: ${start}`).toBeGreaterThanOrEqual(0);
  const j = text.indexOf("\n## ", i + start.length);
  return j === -1 ? text.slice(i) : text.slice(i, j);
};

describe("metrics2 docs", () => {
  const readme = read("docs/metrics/README.md");
  const tables: [string, readonly string[]][] = [
    ["runs.csv", RUNS_COLUMNS],
    ["gates.csv", GATES_COLUMNS],
    ["calls.csv", CALLS_COLUMNS],
    ["evals.csv", EVALS_COLUMNS],
    ["defects.csv", DEFECTS_COLUMNS],
    ["health.csv", HEALTH_COLUMNS],
    ["tasks.csv", TASKS_COLUMNS],
  ];

  for (const [file, columns] of tables) {
    it(`metrics2 AC-10: README gives each column of ${file} one line of meaning`, () => {
      const part = section(readme, `## \`${file}\``);
      for (const c of columns) {
        const line = part.split("\n").find((l) => l.startsWith(`| \`${c}\``));
        expect(line, `${file}: column ${c}`).toBeDefined();
        expect((line as string).replace(/`[^`]*`/g, "").replace(/[|\-\s]/g, "").length, `${file}: ${c}`).toBeGreaterThan(3);
      }
    });
  }

  it("metrics2 AC-10: README names the nine files", () => {
    for (const f of FILES) expect(readme, f).toContain(`\`${f}\``);
  });

  it("metrics2 AC-10: glossary entry Metrics tables names the nine files", () => {
    const glossary = read("docs/GLOSSARY.md");
    const i = glossary.indexOf("- **Metrics tables**");
    expect(i).toBeGreaterThanOrEqual(0);
    const j = glossary.indexOf("\n- **", i + 5);
    const entry = glossary.slice(i, j === -1 ? undefined : j);
    for (const f of FILES) expect(entry, f).toContain(f);
  });
});
