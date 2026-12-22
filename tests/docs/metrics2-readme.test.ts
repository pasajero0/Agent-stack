import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFECTS_COLUMNS } from "../../src/journal/defects-table.js";
import { EVALS_COLUMNS } from "../../src/journal/evals-table.js";
import { HEALTH_COLUMNS } from "../../src/journal/health-table.js";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");

/** The columns of the tables that the removed driver wrote: the files of docs/metrics stay, so the README still explains them. */
const RUNS_COLUMNS: readonly string[] = [
  "format",
  "run_id",
  "date",
  "mode",
  "stage",
  "status",
  "tasks",
  "first_pass",
  "attempts",
  "gate_answers",
  "stops_attempts",
  "stops_blocked",
  "stops_review_loop",
  "stops_fuse",
  "stops_decision",
  "stops_test_conflict",
  "stops_tests_changed",
  "stops_refused_command",
  "stops_unknown",
  "quiet_stops",
  "deferred",
  "calls",
  "work_sec",
  "wait_sec",
  "cost_usd",
  "cost_unknown_calls",
  "cleanup_off",
  "size",
  "plan_estimate_sec",
  "commits",
  "changed_lines",
  "test_sec",
  "model_sec",
  "min_per_100_lines",
  "description",
  "stops_network",
  "stops_load",
  "cost_per_committed_task",
];

const GATES_COLUMNS: readonly string[] = [
  "format",
  "run_id",
  "gate",
  "answer",
  "asked",
  "answered",
  "wait_sec",
  "has_comment",
  "by",
  "ground",
];

const CALLS_COLUMNS: readonly string[] = [
  "format",
  "run_id",
  "call_no",
  "role",
  "step_no",
  "step",
  "model",
  "effort",
  "outcome",
  "turns",
  "duration_ms",
  "cost_usd",
  "input_tokens",
  "output_tokens",
  "cache_read_tokens",
  "cache_write_tokens",
  "denials",
];

const TASKS_COLUMNS: readonly string[] = [
  "format",
  "run_id",
  "task",
  "kind",
  "attempts",
  "first_pass",
  "committed",
  "work_sec",
  "checks_sec",
  "cost_usd",
  "cost_implement_usd",
  "cost_review_usd",
  "cost_other_usd",
  "models",
  "check_reruns",
  "review_blocks",
];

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

  it("metrics2 AC-10: glossary entry Metrics tables names the three files", () => {
    const glossary = read("docs/GLOSSARY.md");
    const i = glossary.indexOf("- **Metrics tables**");
    expect(i).toBeGreaterThanOrEqual(0);
    const j = glossary.indexOf("\n- **", i + 5);
    const entry = glossary.slice(i, j === -1 ? undefined : j);
    for (const f of ["evals.csv", "defects.csv", "health.csv"]) expect(entry, f).toContain(f);
  });
});
