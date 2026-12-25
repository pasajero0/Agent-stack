import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { countRuns } from "../../src/journal/stats-count.js";
import { readRuns } from "../../src/journal/stats-read.js";
import { tableLines } from "../../src/journal/stats-table.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "notes1-table-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const step = JSON.stringify({ type: "step", time: "2026-12-03T10:00:00.000Z", workflow: "task", step: "implement", attempt: 1, seconds: 5, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null });
const done = JSON.stringify({ type: "answer", time: "2026-12-03T10:05:00.000Z", workflow: "task", kind: "done" });

function journal(id: string, text: string): void {
  const d = join(dir, ".claude", "tmp", "workflow-runs", id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), text);
}

describe("notes1 table", () => {
  it("notes1 AC-2: tableLines takes the budget as its own parameter and the summaries of countRuns", () => {
    const open = "r-20261203-100001";
    journal(open, `${step}\n`);
    journal("r-20261203-100002", `${step}\n${done}\n`);
    const found = readRuns(dir, undefined);
    const counted = countRuns(found.runs, open);
    const out = tableLines(counted, found, undefined, { target: 0, warning: "warning: test" });
    const i = out.findIndex((l) => l.startsWith("error budget:"));
    expect(i).toBeGreaterThan(0);
    expect(out[i - 1]).toBe("warning: test");
    expect(out[i]).toMatch(/target at most 0: within$/);
  });
});
