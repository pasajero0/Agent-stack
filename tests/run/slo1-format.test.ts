import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { statsRun } from "../../src/run/reports/stats/run.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-01T00:10:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "slo1-format-"));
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

function putRun(id: string, body: RunFile, calls: Record<string, unknown> = {}): void {
  const d = join(dir, ".claude", "tmp", "runs", id);
  mkdirSync(join(d, "calls"), { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...body, names: "jira" }));
  for (const [name, c] of Object.entries(calls)) writeFileSync(join(d, "calls", name), JSON.stringify(c));
}

async function text(): Promise<string[]> {
  const lines: string[] = [];
  expect(await statsRun({ projectDir: dir, out: (l) => lines.push(l), now: NOW })).toBe(0);
  return lines;
}

async function json(): Promise<Record<string, any>> {
  const lines: string[] = [];
  expect(await statsRun({ projectDir: dir, out: (l) => lines.push(l), json: true, now: NOW })).toBe(0);
  return JSON.parse(lines[0] ?? "");
}

const task = (id: string, attempts: number, commit: string | null): RunFile["tasks"][number] => ({
  id, taskBase: null, attempts, blockingCount: null, lastFeedback: null, checks: [], notes: [],
  allowedChanges: [], pendingChanges: [], commit,
});

const A = "r-20261120-101500";
const B = "r-20261121-083000";

/** Story run: 2 tasks, 3 attempts, 25:00 work (5:00 rework), 3:00 waiting, no progress.log (unknown split). */
function seedTask(): void {
  putRun(A, run(A, {
    costUsd: 1.5, tasks: [task("T1", 1, "abc"), task("T2", 2, "def")],
    steps: [
      { step: "implement:T1", start: "2026-11-20T10:15:00.000Z", end: "2026-11-20T10:25:00.000Z" },
      { step: "implement:T2", start: "2026-11-20T10:25:00.000Z", end: "2026-11-20T10:35:00.000Z" },
      { step: "implement:T2", start: "2026-11-20T10:35:00.000Z", end: "2026-11-20T10:40:00.000Z" },
      { step: "gate:accept", start: "2026-11-20T10:40:00.000Z", end: "2026-11-20T10:43:00.000Z" },
    ],
  }));
}

const from = (l: string[], head: string): string[] => l.slice(l.indexOf(head));

describe("slo1 format", () => {
  it("slo1 AC-1: task block first (no runs here), then the story block with the Contract's lines; AC-14 header and budget", async () => {
    seedTask();
    const l = await text();
    const i = l.indexOf("driver SLO · task · no runs in the window");
    expect(i).toBeGreaterThan(l.findIndex((x) => x.startsWith("  cost:")));
    expect(l.slice(i)).toEqual([
      "driver SLO · task · no runs in the window",
      "driver SLO · story · 1 run (fewer than 20)",
      "  first pass 50% (1/2) · target ≥ 75% · below",
      "  finished 100% (1/1) · target ≥ 90% · ok",
      "  without a stop 100% (1/1) · target ≥ 60% · ok",
      "  attempts per task 1.50 (3/2) · target ≤ 1.30 · below",
      "  cost per task $0.75 (2 tasks) · target ≤ $2.00 · ok",
      "  roles: no calls",
      "  throughput: 4.80 tasks per hour · $0.75 per task · waited 3:00 per run · estimate —",
      "  time by step: spec 0:00 · plan 0:00 · implement 25:00 · checks 0:00 · base-check 0:00 · review 0:00 · other 0:00",
      "  cost by step: unknown (1 run with unknown split)",
      "  rework: 20% of work time (5:00) · — of cost",
      "  error budget: spent — first pass, attempts per task below target; new features wait · based on 1 run",
      "  norm: no norm yet (1 finished run, need 3)",
      "  time per committed task: S — (target ≤ 20 min) · M — (target ≤ 20 min) · L — (target ≤ 20 min) · unknown 12.5 min (2 tasks)",
      // The Factory block (factory numbers) follows the SLO blocks.
      "Factory · 1 run (r-20261120-101500 to r-20261120-101500)",
      "  share without a human: answers: no data · 100% of runs without a human answer (1/1)",
      "  defects after merge (all releases): no data",
      "  owner minutes per change: 0.0 min (2 committed tasks)",
    ]);
  });

  it("slo1 AC-11: nothing to count shows — with no verdict; no steps gives — for every time measure (AC-12)", async () => {
    putRun(B, run(B, { mode: "task" }));
    const l = from(await text(), "driver SLO · task · 1 run (fewer than 20)");
    expect(l.slice(0, 15)).toEqual([
      "driver SLO · task · 1 run (fewer than 20)",
      "  first pass — · target ≥ 75%",
      "  finished 100% (1/1) · target ≥ 90% · ok",
      "  without a stop 100% (1/1) · target ≥ 60% · ok",
      "  attempts per task — · target ≤ 1.30",
      "  cost per task — · target ≤ $2.00",
      "  roles: no calls",
      "  throughput: — tasks per hour · — per task · waited — per run · estimate — · 1 run without times",
      "  time by step: —",
      "  cost by step: unknown (1 run with unknown split)",
      "  rework: — of work time · — of cost",
      "  error budget: ok — every measure meets its target · based on 1 run",
      "  norm: no norm yet (1 finished run, need 3)",
      "  time per committed task: S — (target ≤ 20 min) · M — (target ≤ 20 min) · L — (target ≤ 20 min) · unknown —",
      "driver SLO · story · no runs in the window",
    ]);
  });

  it("slo1 AC-1: running and waiting runs are left out; the window is the last 20 of the mode; modes stay apart", async () => {
    for (let n = 0; n < 21; n++) putRun(`r-20261101-1015${String(n).padStart(2, "0")}`, run(`r-20261101-1015${String(n).padStart(2, "0")}`));
    putRun("r-20261102-101500", run("r-20261102-101500", { status: "waiting" }));
    putRun("r-20261102-101501", run("r-20261102-101501", { mode: "task", status: "cancelled" }));
    const l = await text();
    expect(l).toContain("driver SLO · story · 20 runs");
    expect(l).toContain("driver SLO · task · 1 run (fewer than 20)");
    const task = from(l, "driver SLO · story · 20 runs");
    expect(task).toContain("  finished 100% (20/20) · target ≥ 90% · ok");
    expect(task.some((x) => x.includes("based on"))).toBe(false);
    expect(l).toContain("  finished 0% (0/1) · target ≥ 90% · below");
    expect(l.indexOf("driver SLO · task · 1 run (fewer than 20)")).toBeLessThan(l.indexOf("driver SLO · story · 20 runs"));
  });

  it("slo1 AC-11: a role with calls has a line; one without has none", async () => {
    const okReview = { type: "result", subtype: "success", is_error: false, num_turns: 2, structured_output: { spec: "pass", quality: "pass", verifyProves: true, findings: [] } };
    const maxTurns = { type: "result", subtype: "error_max_turns", is_error: true, num_turns: 60 };
    putRun(A, run(A, { calls: 2 }), {
      "1-review.json": { argv: ["claude"], exitCode: 0, result: okReview },
      "2-review.json": { argv: ["claude"], exitCode: 0, result: maxTurns },
    });
    const l = await text();
    expect(l).toContain("  role review: ok 50% (1/2) · schema 0 · max-turns 1");
    expect(l.some((x) => x.startsWith("  role implement"))).toBe(false);
    expect(l).not.toContain("  roles: no calls");
  });

  it("slo1 AC-8: one error budget line per block: spent names the measures below; ok over a full window; based on n runs", async () => {
    // story: 20 runs, each one task passed on the first attempt → every measure ok, full window.
    for (let n = 0; n < 20; n++) {
      const id = `r-20261101-1015${String(n).padStart(2, "0")}`;
      putRun(id, run(id, { costUsd: 1, tasks: [task("T1", 1, "abc")] }));
    }
    // task: 2 runs, each one task on the second attempt → first pass and attempts per task below.
    for (const id of ["r-20261102-101500", "r-20261102-101501"]) {
      putRun(id, run(id, { mode: "task", costUsd: 0.5, tasks: [task("T1", 2, "abc")] }));
    }
    const l = await text();
    const budget = l.filter((x) => x.startsWith("  error budget:"));
    expect(budget).toEqual([
      "  error budget: spent — first pass, attempts per task below target; new features wait · based on 2 runs",
      "  error budget: ok — every measure meets its target",
    ]);
    const j = await json();
    expect(j["slo"]["modes"]["task"]["budget"]).toEqual({ spent: true, below: ["firstPass", "attemptsPerTask"], basedOn: 2 });
    expect(j["slo"]["modes"]["story"]["budget"]).toEqual({ spent: false, below: [], basedOn: 20 });
  });

  it("slo1 AC-9: --json is version 5 with every v4 key and the slo object", async () => {
    seedTask();
    const j = await json();
    expect(j["version"]).toBe(6);
    for (const k of ["runs", "totals", "skipped", "warnings"]) expect(j).toHaveProperty(k);
    expect(j["slo"]["targets"]).toEqual({ firstPass: 0.75, finished: 0.9, noStop: 0.6, attemptsPerTask: 1.3, costPerTask: 2 });
    expect(Object.keys(j["slo"]["modes"])).toEqual(["task", "story"]);
    const t = j["slo"]["modes"]["story"];
    expect(t).toMatchObject({ window: 20, runs: 1 });
    expect(t["measures"]["firstPass"]).toEqual({ good: 1, of: 2, value: 0.5, verdict: "below" });
    expect(t["measures"]["attemptsPerTask"]).toEqual({ sum: 3, of: 2, value: 1.5, verdict: "below" });
    expect(t["measures"]["costPerTask"]).toEqual({ sum: 1.5, of: 2, value: 0.75, costUnknownCalls: 0, verdict: "ok" });
    expect(Object.keys(t["roles"])).toEqual(["scout", "clarify", "spec", "plan", "implement", "review"]);
    expect(t["roles"]["implement"]).toEqual({ calls: 0, ok: 0, okShare: null, schema: 0, maxTurns: 0 });
    expect(t["throughput"]).toEqual({ committed: 2, workSec: 1500, tasksPerHour: 4.8, waitSecPerRun: 180, runsWithoutTimes: 0, estimate: null });
    expect(Object.keys(t["split"]["byKind"])).toEqual(["spec", "plan", "implement", "checks", "base-check", "review", "other"]);
    expect(t["split"]["byKind"]["implement"]).toEqual({ workSec: 1500, costUsd: null });
    expect(t["split"]).toMatchObject({ notLinkedCostUsd: null, costUnknownCalls: 0, runsUnknownSplit: 1 });
    expect(t["rework"]).toEqual({ workSec: 300, workShare: 0.2, costUsd: null, costShare: null });
    expect(t["budget"]).toEqual({ spent: true, below: ["firstPass", "attemptsPerTask"], basedOn: 1 });
    expect(j["slo"]["modes"]["task"]["budget"]["spent"]).toBeNull();
  });

  it("slo1 AC-11: with no run counted the text has no SLO block and the JSON has both modes at 0 runs", async () => {
    putRun(A, "{oops" as unknown as RunFile);
    expect((await text()).some((x) => x.startsWith("driver SLO"))).toBe(false);
    const j = await json();
    for (const m of ["task", "story"]) {
      expect(j["slo"]["modes"][m]).toMatchObject({ window: 20, runs: 0, budget: { spent: null, below: [], basedOn: 0 } });
      expect(j["slo"]["modes"][m]["measures"]["firstPass"]).toMatchObject({ of: 0, value: null, verdict: null });
    }
  });

  it("slo1 AC-12: a run without steps is counted in runs without times and in the unknown split (JSON)", async () => {
    putRun(B, run(B, { mode: "task" }));
    const q = (await json())["slo"]["modes"]["task"];
    expect(q["throughput"]).toMatchObject({ tasksPerHour: null, waitSecPerRun: null, runsWithoutTimes: 1, estimate: null });
    expect(q["split"]["runsUnknownSplit"]).toBe(1);
    expect(q["rework"]).toMatchObject({ workShare: null, costShare: null, costUsd: null });
  });

  it("slo1 AC-15: targets from gates.json show; a bad value gives a warning before the run warnings; no control character prints", async () => {
    seedTask();
    mkdirSync(join(dir, ".claude"), { recursive: true });
    writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ driverTargets: { firstPass: 0.5, finished: "a\u001b[31mb" } }));
    const l = await text();
    expect(l).toContain("  first pass 50% (1/2) · target ≥ 50% · ok");
    const w = l.filter((x) => x.startsWith("warning:"));
    expect(w[0]).toBe("warning: gates.json → driverTargets.finished \"a\\u001b[31mb\" is not valid; using 0.9");
    for (const line of l) expect(line).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
    expect((await json())["warnings"][0]).toContain("driverTargets.finished");
  });
});
