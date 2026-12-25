/** budget1 AC-1, AC-2: the line `task runs:` of `agent-stack stats`, and the CSV columns `work_minutes` and `code_passes`. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "budget1-task-runs-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const RUNS = join(".claude", "tmp", "workflow-runs");

const step = (workflow: string, name: string, seconds: number): string =>
  JSON.stringify({ type: "step", time: "2026-12-03T10:00:00.000Z", workflow, step: name, attempt: 1, seconds, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null });
const done = (workflow: string): string => JSON.stringify({ type: "answer", time: "2026-12-03T10:30:00.000Z", workflow, kind: "done" });

function journal(id: string, ...l: string[]): void {
  const d = join(dir, RUNS, id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), `${l.join("\n")}\n`);
}

/**
 * Four task runs, oldest first, not in the order of their minutes:
 * 400 s (6.67 min, 1 pass), 62 s (1.03 min, 1 pass), 250 s (4.17 min, 1 pass), 125 s (2.08 min, 3 passes).
 * Mean 837 s / 4 = 3.4875 min; median (125 + 250) / 2 s = 3.125 min; passes 6 / 4 = 1.5.
 * The docs run has many minutes and code passes and must not count.
 */
function seed(): void {
  journal("r-20261203-090000", step("task", "code", 400), done("task"));
  journal("r-20261203-100000", step("task", "code", 62), done("task"));
  journal("r-20261203-110000", step("task", "code", 200), step("task", "checks", 50), done("task"));
  journal("r-20261203-120000", step("task", "code", 40), step("task", "code", 40), step("task", "code", 45), done("task"));
  journal("r-20261203-130000", step("docs", "code", 6000), step("docs", "code", 1), step("docs", "code", 1), step("docs", "code", 1), step("docs", "code", 1), done("docs"));
}

async function run(csv?: string): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await statsCommand(csv === undefined ? {} : { csv }, { projectDir: dir, out: (l) => out.push(l) });
  return { code, out };
}

describe("budget1 task runs", () => {
  it("budget1 AC-1: prints task runs with the mean and the median of the work minutes and the mean of the code passes; other workflows do not count", async () => {
    seed();
    const { code, out } = await run();
    expect(code).toBe(0);
    const line = "task runs: 4; work per run: mean 3.5 min, median 3.1 min; code passes per run: mean 1.5";
    expect(out.filter((l) => l.startsWith("task runs:"))).toEqual([line]);
    const lastOldLine = out.lastIndexOf("cost by model:") + 3;
    const at = out.indexOf(line);
    expect(at).toBeGreaterThan(lastOldLine);
    expect(out[at + 1]).toMatch(/^error budget:/);
  });

  it("budget1 AC-2: the CSV header ends with work_minutes,code_passes and each run has its work minutes and code passes", async () => {
    seed();
    const file = join(dir, "s.csv");
    const { code } = await run(file);
    expect(code).toBe(0);
    const rows = readFileSync(file, "utf8").trimEnd().split("\n");
    expect(rows[0]!.endsWith(",work_minutes,code_passes")).toBe(true);
    expect(rows[0]!.split(",")).toHaveLength(15);
    expect(rows.slice(1).map((r) => r.split(",").slice(0, 1).concat(r.split(",").slice(13)))).toEqual([
      ["r-20261203-090000", "6.7", "1"],
      ["r-20261203-100000", "1.0", "1"],
      ["r-20261203-110000", "4.2", "1"],
      ["r-20261203-120000", "2.1", "3"],
      ["r-20261203-130000", "100.1", "5"],
    ]);
  });
});
