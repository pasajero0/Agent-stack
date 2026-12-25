import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";
import { countRuns } from "../../src/journal/stats-count.js";
import { readRuns } from "../../src/journal/stats-read.js";
import { writeCsv } from "../../src/journal/stats-csv.js";

let dir: string;
let outDir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "notes1-csv-"));
  outDir = mkdtempSync(join(tmpdir(), "notes1-csv-out-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outDir, { recursive: true, force: true });
});

const RUNS = join(".claude", "tmp", "workflow-runs");
const ID = "r-20261203-101500";

const start = (): string => JSON.stringify({ type: "start", time: "2026-12-03T10:00:00.000Z", workflow: "task" });
const step = (seconds: number): string =>
  JSON.stringify({ type: "step", time: "2026-12-03T10:05:00.000Z", workflow: "task", step: "implement", attempt: 1, seconds, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null });

function journal(...l: string[]): void {
  const d = join(dir, RUNS, ID);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), `${l.join("\n")}\n`);
}

describe("notes1 csv", () => {
  it("notes1 AC-1: writeCsv writes the cells from the summary it gets, not from a new count", () => {
    journal(start(), step(5));
    const { runs } = readRuns(dir, undefined);
    const { summaries } = countRuns(runs, null);
    const run = runs[0];
    const summary = summaries[0];
    if (run === undefined || summary === undefined) throw new Error("no run counted");
    const file = join(outDir, "a.csv");
    expect(writeCsv(file, [{ run, summary: { ...summary, work: 600, stops: ["a", "b"] } }], dir)).toBeNull();
    const cells = readFileSync(file, "utf8").split("\n")[1]?.split(",") ?? [];
    expect(cells[3]).toBe("2");
    expect(cells[4]).toBe("600");
    expect(cells[13]).toBe("10.0");
  });

  it("notes1 AC-5: a run with no answer line gives the same CSV bytes with a live lock and with none", async () => {
    journal(start(), step(5));
    const lockDir = join(dir, ".claude", "tmp", "runs");
    mkdirSync(lockDir, { recursive: true });
    const run = async (csv: string): Promise<string[]> => {
      const out: string[] = [];
      await statsCommand({ csv }, { projectDir: dir, out: (l) => out.push(l) });
      return out;
    };
    writeFileSync(join(lockDir, "lock"), JSON.stringify({ id: ID, pid: process.pid }));
    const live = await run(join(outDir, "live.csv"));
    rmSync(join(lockDir, "lock"));
    const none = await run(join(outDir, "none.csv"));
    expect(readFileSync(join(outDir, "live.csv"))).toEqual(readFileSync(join(outDir, "none.csv")));
    expect(live.some((l) => /\bkilled\b/.test(l))).toBe(false);
    expect(none.some((l) => /\bkilled\s+1\b/.test(l))).toBe(true);
  });
});
