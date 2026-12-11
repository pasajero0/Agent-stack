import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { defectsTable } from "../../src/run/reports/metrics/defects-table.js";
import { METRICS_FORMAT } from "../../src/run/reports/metrics/csv.js";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { buildFactory, factoryLines } from "../../src/run/reports/stats/factory.js";
import { statsRun } from "../../src/run/reports/stats/run.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-12-01T00:00:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "factory-stats-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(id: string, over: Partial<RunFile> = {}): RunFile {
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null, ...over,
  } as RunFile;
}

function putRun(body: RunFile): void {
  const d = join(dir, ".claude", "tmp", "runs", body.id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...body, names: "jira" }));
}

/** A gate record with its step entry: waits `waitSec` seconds. */
function gate(id: string, at: string, waitSec: number, extra: Record<string, string> = {}): Pick<RunFile, "gates" | "steps"> {
  const start = new Date(Date.parse(at) - waitSec * 1000).toISOString();
  return {
    gates: [{ gate: "gate:accept", at, decision: "accept", comment: null, ...extra }],
    steps: [{ step: "gate:accept", start, end: null }],
  } as unknown as Pick<RunFile, "gates" | "steps">;
}

const task = (commit: string | null): RunFile["tasks"][number] =>
  ({ id: "task-1", taskBase: null, attempts: 1, blockingCount: null, lastFeedback: null, checks: [], notes: [], allowedChanges: [], pendingChanges: [], commit }) as unknown as RunFile["tasks"][number];

const HEAD = "| # | Date | Defect | Found by | Class | Cause | Escaped? | Closed by | Test |\n|---|---|---|---|---|---|---|---|---|\n";
const drow = (n: number, escaped: string, closed: string): string => `| ${n} | 1/1 | text | audit | env | c | ${escaped} | ${closed} | yes |\n`;
function putDefects(body: string): void {
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, "docs", "defects.md"), body);
}

const factory = (): ReturnType<typeof buildFactory> => buildFactory(collectStats(dir, NOW).runs, defectsTable(dir).rows);

describe("Factory block", () => {
  it("factory AC-1: share of answers and of runs without a human ground; no ground counts as human", () => {
    putRun(run("r-20261201-100000", gate("a", "2026-12-01T10:10:00Z", 60, { by: "chat", ground: "policy" })));
    putRun(run("r-20261201-110000", gate("b", "2026-12-01T11:10:00Z", 60, { by: "human", ground: "human" })));
    putRun(run("r-20261201-120000", gate("c", "2026-12-01T12:10:00Z", 60)));
    putRun(run("r-20261201-130000", gate("d", "2026-12-01T13:10:00Z", 60, { by: "chat", ground: "policy" })));
    const f = factory();
    expect(f.withoutHuman).toEqual({ answers: 4, nonHuman: 2, share: 0.5 });
    expect(f.runsWithoutHuman).toEqual({ runs: 4, withoutHuman: 2, share: 0.5 });
    expect(f.window).toEqual({ runs: 4, from: "r-20261201-100000", to: "r-20261201-130000" });
    expect(factoryLines(f).join("\n")).toContain("50% of answers (2/4) · 50% of runs without a human answer (2/4)");
  });

  it("factory AC-1: no gate answers -> no data for the share", () => {
    putRun(run("r-20261201-100000"));
    const f = factory();
    expect(f.withoutHuman.share).toBeNull();
    // fix-1 AC-4: the known runs share still shows when the answers have no data.
    expect(factoryLines(f)[1]).toBe("  share without a human: answers: no data · 100% of runs without a human answer (1/1)");
  });

  it("fix-1 AC-4: no runs at all -> both shares no data; the line says plain 'no data'", () => {
    expect(factoryLines(factory())[1]).toBe("  share without a human: no data");
  });

  it("fix-1 AC-4: answers known, runs share unknown is formatted on its own", () => {
    const f = factory();
    const lines = factoryLines({ ...f, withoutHuman: { answers: 2, nonHuman: 1, share: 0.5 } });
    expect(lines[1]).toBe("  share without a human: 50% of answers (1/2) · runs: no data");
  });

  it("fix-1 AC-3: defects line has one label, no double parentheses, releases sorted by version", () => {
    putDefects(HEAD + drow(1, "yes", "0.10.0 `a`") + drow(2, "yes", "0.9.1 `b`") + drow(3, "yes", "open") + drow(4, "yes", "0.4.1 `c`"));
    const line = factoryLines(factory())[2] ?? "";
    expect(line).toBe("  defects after merge (all releases): 4 — 0.4.1 1 · 0.9.1 1 · 0.10.0 1 · no release 1");
    expect(line).not.toMatch(/\).*\(/);
  });

  it("fix-1 AC-2: the Factory block prints with no runs, and --json carries the same fields", async () => {
    const text: string[] = [];
    await statsRun({ projectDir: dir, out: (l) => text.push(l), now: NOW });
    expect(text.filter((l) => l.startsWith("Factory"))).toEqual(["Factory · no runs in the window"]);
    expect(text).toContain("  owner minutes per change: no data");
    const json: string[] = [];
    await statsRun({ projectDir: dir, out: (l) => json.push(l), now: NOW, json: true });
    const parsed = JSON.parse(json.join("")) as { factory: ReturnType<typeof buildFactory> };
    expect(Object.keys(parsed.factory).sort()).toEqual(["escaped", "ownerMinPerChange", "runsWithoutHuman", "window", "withoutHuman"]);
  });

  it("factory AC-2: escaped defects per release, from the Escaped? column", () => {
    putDefects(
      HEAD + drow(1, "yes (history)", "0.4.1 `a`") + drow(2, "no", "0.4.1 `a`") + drow(3, "yes", "0.4.1 `b`") + drow(4, "yes", "0.5.0 `c`") + drow(5, "yes", "open"),
    );
    const f = factory();
    expect(f.escaped).toEqual({ total: 4, byRelease: { "0.4.1": 2, "0.5.0": 1, "no release": 1 } });
    expect(factoryLines(f).join("\n")).toContain("defects after merge (all releases): 4 — 0.4.1 2 · 0.5.0 1 · no release 1");
  });

  it("factory AC-2: no defects file -> no data; a table with no escaped row -> 0", () => {
    expect(factory().escaped.total).toBeNull();
    expect(factoryLines(factory()).join("\n")).toContain("defects after merge (all releases): no data");
    putDefects(HEAD + drow(1, "no", "0.4.1 `a`"));
    expect(factory().escaped).toEqual({ total: 0, byRelease: {} });
  });

  it("factory AC-2: defects.csv rows carry escaped yes/no after release, at the common format", () => {
    putDefects(HEAD + drow(1, "yes (x)", "0.4.1 `a`") + drow(2, "no", "—"));
    const rows = defectsTable(dir).rows;
    expect(rows.map((r) => r.slice(-2))).toEqual([["0.4.1", "yes"], [null, "no"]]);
    expect(rows[0]?.[0]).toBe(METRICS_FORMAT);
  });

  it("factory AC-3: owner minutes = human wait / committed tasks; policy answers do not count", () => {
    putRun(run("r-20261201-100000", { ...gate("a", "2026-12-01T10:10:00Z", 600), tasks: [task("c1"), task("c2"), task(null)] }));
    putRun(run("r-20261201-110000", { ...gate("b", "2026-12-01T11:10:00Z", 6000, { ground: "policy", by: "chat" }), tasks: [task("c3")] }));
    const f = factory();
    expect(f.ownerMinPerChange).toEqual({ minutes: 10 / 3, waitSec: 600, committed: 3 });
    expect(factoryLines(f).join("\n")).toContain("owner minutes per change: 3.3 min (3 committed tasks)");
  });

  it("factory AC-3: no committed task -> no data, not 0", () => {
    putRun(run("r-20261201-100000", gate("a", "2026-12-01T10:10:00Z", 600)));
    expect(factory().ownerMinPerChange.minutes).toBeNull();
    expect(factoryLines(factory()).join("\n")).toContain("owner minutes per change: no data");
  });

  it("factory AC-4: run --stats prints one Factory block and --json carries the same fields", async () => {
    putRun(run("r-20261201-100000", { ...gate("a", "2026-12-01T10:10:00Z", 600), tasks: [task("c1")] }));
    const text: string[] = [];
    await statsRun({ projectDir: dir, out: (l) => text.push(l), now: NOW });
    expect(text.filter((l) => l.startsWith("Factory"))).toHaveLength(1);
    expect(text.join("\n")).toContain("owner minutes per change: 10.0 min (1 committed task)");
    const json: string[] = [];
    await statsRun({ projectDir: dir, out: (l) => json.push(l), now: NOW, json: true });
    const parsed = JSON.parse(json.join("")) as { factory: ReturnType<typeof buildFactory> };
    expect(parsed.factory.ownerMinPerChange).toEqual({ minutes: 10, waitSec: 600, committed: 1 });
    expect(parsed.factory.withoutHuman.share).toBe(0);
    expect(parsed.factory.window.runs).toBe(1);
  });
});
