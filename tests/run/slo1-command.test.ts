import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { runCommand, type RunOptions } from "../../src/commands/run.js";
import { program } from "../../src/cli.js";
import type { RunFile } from "../../src/run/core/types/types.js";

let dir: string;
let outside: string;
let savedClaude: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "slo1-command-"));
  outside = mkdtempSync(join(tmpdir(), "slo1-command-fake-"));
  savedClaude = process.env["AGENT_STACK_CLAUDE"];
});
afterEach(() => {
  if (savedClaude === undefined) delete process.env["AGENT_STACK_CLAUDE"];
  else process.env["AGENT_STACK_CLAUDE"] = savedClaude;
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const runs = (): string => join(dir, ".claude", "tmp", "runs");

// run / putRun / putCall / putLock as in tests/run/stats-collect.test.ts.
function run(id: string, over: Partial<RunFile> = {}): RunFile {
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null, ...over,
  } as RunFile;
}

function putRun(folder: string, body: unknown): string {
  const d = join(runs(), folder);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "run.json"), typeof body === "string" ? body : JSON.stringify({ ...body, names: "jira" }));
  return d;
}

function putCall(folder: string, name: string, body: unknown): void {
  const d = join(runs(), folder, "calls");
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, name), typeof body === "string" ? body : JSON.stringify(body));
}

function putLock(id: string, pid: number): void {
  mkdirSync(runs(), { recursive: true });
  writeFileSync(join(runs(), "lock"), JSON.stringify({ id, pid }));
}

function putLog(folder: string, lines: string[]): void {
  writeFileSync(join(runs(), folder, "progress.log"), lines.join("\n") + "\n");
}

function putGates(body: string): void {
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, ".claude", "gates.json"), body);
}

// snapshot() as in tests/run/stats-command.test.ts.
function snapshot(root: string): string[] {
  const lines: string[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const s = statSync(p);
      lines.push(`${relative(root, p)} ${s.isDirectory() ? "dir" : s.size} ${s.mtimeMs}`);
      if (s.isDirectory()) walk(p);
    }
  };
  walk(root);
  return lines;
}

async function call(options: RunOptions): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await runCommand(undefined, undefined, options, { projectDir: dir, out: (l) => out.push(l) });
  return { code, out };
}

async function text(): Promise<string[]> {
  const r = await call({ stats: true });
  expect(r.code).toBe(0);
  return r.out;
}

/** The parsed `--stats --json` output; the tests check it key by key. */
async function json(): Promise<Record<string, any>> {
  const r = await call({ stats: true, json: true });
  expect(r.code).toBe(0);
  return JSON.parse(r.out[0] ?? "");
}

const review = (cost: number): unknown => ({
  argv: ["claude"], exitCode: 0,
  result: {
    type: "result", subtype: "success", is_error: false, num_turns: 2, total_cost_usd: cost,
    structured_output: { spec: "pass", quality: "pass", verifyProves: true, findings: [] },
  },
});

const task = (id: string, attempts: number, commit: string | null): RunFile["tasks"][number] => ({
  id, taskBase: null, attempts, blockingCount: null, lastFeedback: null, checks: [], notes: [],
  allowedChanges: [], pendingChanges: [], commit,
});

const head = (at: string, step: string, n: number, of: number): string => `${at}\t${step}\t-> review · call ${n}/${of} ...`;

const TA = "r-20261120-101500";
const TB = "r-20261121-083000";
const TW = "r-20261122-090000";
const Q = "r-20261123-100000";
const TR = "r-20261124-090000";
const RUN_WARNING = `${TB}: calls/1-*.json is missing`;
const DEFAULTS = { firstPass: 0.75, finished: 0.9, noStop: 0.6, attemptsPerTask: 1.3, costPerTask: 2 };

/**
 * Two story window runs (one with a progress.log, one without), a waiting and a running story run (left out), and
 * one task run with a progress.log. `lock` adds TR and the lock that keeps it running.
 */
function seed(lock = true): void {
  putRun(TA, run(TA, {
    costUsd: 0.3, calls: 2, tasks: [task("T1", 1, "abc")],
    steps: [
      { step: "implement:T1", start: "2026-11-20T10:15:00.000Z", end: "2026-11-20T10:20:00.000Z" },
      { step: "review:T1", start: "2026-11-20T10:20:00.000Z", end: "2026-11-20T10:22:00.000Z" },
      { step: "gate:accept", start: "2026-11-20T10:22:00.000Z", end: "2026-11-20T10:25:00.000Z" },
    ],
  }));
  putCall(TA, "1-review.json", review(0.1));
  putCall(TA, "2-review.json", review(0.2));
  putLog(TA, [
    "2026-11-20T10:15:00.000Z\timplement:T1\tstart \u001b[31mred\u0007",
    head("2026-11-20T10:21:00.000Z", "review:T1", 1, 2),
    head("2026-11-20T10:30:00.000Z", "review:T1", 2, 2),
  ]);
  putRun(TB, run(TB, {
    status: "cancelled", costUsd: 1, calls: 1, tasks: [task("T1", 2, null)],
    steps: [
      { step: "implement:T1", start: "2026-11-21T08:30:00.000Z", end: "2026-11-21T08:40:00.000Z" },
      { step: "implement:T1", start: "2026-11-21T08:40:00.000Z", end: "2026-11-21T08:45:00.000Z" },
    ],
  }));
  putRun(TW, run(TW, {
    status: "waiting", tasks: [task("T1", 5, null)],
    steps: [{ step: "implement:T1", start: "2026-11-22T09:00:00.000Z", end: "2026-11-22T09:10:00.000Z" }],
  }));
  putRun(Q, run(Q, {
    mode: "task", costUsd: 0.2, calls: 1, tasks: [task("T1", 1, "q")], estimateSec: 300,
    steps: [{ step: "implement:T1", start: "2026-11-23T10:00:00.000Z", end: "2026-11-23T10:06:00.000Z" }],
  }));
  putCall(Q, "1-review.json", review(0.2));
  putLog(Q, [head("2026-11-23T10:01:00.000Z", "implement:T1", 1, 1)]);
  if (lock) {
    putRun(TR, run(TR, {
      status: "running", next: "implement:T1", tasks: [task("T1", 4, null)],
      steps: [{ step: "implement:T1", start: "2026-11-24T09:00:00.000Z", end: null }],
    }));
    putLock(TR, process.pid);
  }
}

const TASK_BLOCK = [
  "driver SLO · task · 1 run (fewer than 20)",
  "  first pass 100% (1/1) · target ≥ 75% · ok",
  "  finished 100% (1/1) · target ≥ 90% · ok",
  "  without a stop 100% (1/1) · target ≥ 60% · ok",
  "  attempts per task 1.00 (1/1) · target ≤ 1.30 · ok",
  "  cost per task $0.20 (1 task) · target ≤ $2.00 · ok",
  "  role review: ok 100% (1/1) · schema 0 · max-turns 0",
  "  throughput: 10.00 tasks per hour · $0.20 per task · waited 0:00 per run · estimate 5:00 → actual 6:00 (1 run)",
  "  time by step: spec 0:00 · plan 0:00 · implement 6:00 · checks 0:00 · base-check 0:00 · review 0:00 · other 0:00",
  "  cost by step: spec $0.00 · plan $0.00 · implement $0.20 · checks $0.00 · base-check $0.00 · review $0.00 · other $0.00 · not linked $0.00",
  "  rework: 0% of work time (0:00) · 0% of cost ($0.00)",
  "  error budget: ok — every measure meets its target · based on 1 run",
  "  norm: no norm yet (1 finished run, need 3)",
  "  time per committed task: S — (target ≤ 20 min) · M — (target ≤ 20 min) · L — (target ≤ 20 min) · unknown 6.0 min (1 task)",
];

const STORY_BLOCK = [
  "driver SLO · story · 2 runs (fewer than 20)",
  "  first pass 50% (1/2) · target ≥ 75% · below",
  "  finished 50% (1/2) · target ≥ 90% · below",
  "  without a stop 100% (2/2) · target ≥ 60% · ok",
  "  attempts per task 1.50 (3/2) · target ≤ 1.30 · below",
  "  cost per task $0.65 (2 tasks) · target ≤ $2.00 · ok",
  "  role review: ok 100% (2/2) · schema 0 · max-turns 0",
  "  throughput: 2.73 tasks per hour · $0.65 per task · waited 1:30 per run · estimate —",
  "  time by step: spec 0:00 · plan 0:00 · implement 20:00 · checks 0:00 · base-check 0:00 · review 2:00 · other 0:00",
  "  cost by step: spec $0.00 · plan $0.00 · implement $0.00 · checks $0.00 · base-check $0.00 · review $0.10 · other $0.00 · not linked $0.20 · 1 run with unknown split",
  "  rework: 23% of work time (5:00) · 0% of cost ($0.00)",
  "  error budget: spent — first pass, finished, attempts per task below target; new features wait · based on 2 runs",
  "  norm: no norm yet (1 finished run, need 3)",
  "  time per committed task: S — (target ≤ 20 min) · M — (target ≤ 20 min) · L — (target ≤ 20 min) · unknown 7.0 min (1 task)",
];

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const mss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const usd = (x: number): string => `$${x.toFixed(2)}`;
const KINDS = ["spec", "plan", "implement", "checks", "base-check", "review", "other"];
const LABEL: Record<string, string> = {
  firstPass: "first pass", finished: "finished", noStop: "without a stop",
  attemptsPerTask: "attempts per task", costPerTask: "cost per task",
};

/** The text lines of one mode, rendered from the JSON numbers (for a fixture with no unknown-cost notes). */
function linesFromJson(mode: string, m: Record<string, any>, t: Record<string, number>): string[] {
  const ms = m["measures"];
  const verdict = (x: { verdict: string | null }): string => (x.verdict === null ? "" : ` · ${x.verdict}`);
  const share = (k: string): string =>
    `  ${LABEL[k]} ${pct(ms[k].value)} (${ms[k].good}/${ms[k].of}) · target ≥ ${pct(t[k] as number)}${verdict(ms[k])}`;
  const a = ms["attemptsPerTask"];
  const c = ms["costPerTask"];
  const roles = Object.entries(m["roles"] as Record<string, { calls: number; ok: number; okShare: number; schema: number; maxTurns: number }>)
    .filter(([, r]) => r.calls > 0)
    .map(([name, r]) => `  role ${name}: ok ${pct(r.okShare)} (${r.ok}/${r.calls}) · schema ${r.schema} · max-turns ${r.maxTurns}`);
  const th = m["throughput"];
  const est = th.estimate === null ? "estimate —" : `estimate ${mss(th.estimate.estimateSec)} → actual ${mss(th.estimate.actualSec)} (${th.estimate.runs} ${th.estimate.runs === 1 ? "run" : "runs"})`;
  const sp = m["split"];
  const unknown = sp.runsUnknownSplit > 0 ? ` · ${sp.runsUnknownSplit} ${sp.runsUnknownSplit === 1 ? "run" : "runs"} with unknown split` : "";
  const rw = m["rework"];
  const b = m["budget"];
  const runs = `${m["runs"]} ${m["runs"] === 1 ? "run" : "runs"}`;
  const based = m["runs"] < m["window"] ? ` · based on ${runs}` : "";
  return [
    `driver SLO · ${mode} · ${runs}${m["runs"] < m["window"] ? ` (fewer than ${m["window"]})` : ""}`,
    share("firstPass"),
    share("finished"),
    share("noStop"),
    `  attempts per task ${a.value.toFixed(2)} (${a.sum}/${a.of}) · target ≤ ${(t["attemptsPerTask"] as number).toFixed(2)}${verdict(a)}`,
    `  cost per task ${usd(c.value)} (${c.of} ${c.of === 1 ? "task" : "tasks"}) · target ≤ ${usd(t["costPerTask"] as number)}${verdict(c)}`,
    ...roles,
    `  throughput: ${th.tasksPerHour.toFixed(2)} tasks per hour · ${usd(c.value)} per task · waited ${mss(th.waitSecPerRun)} per run · ${est}`,
    `  time by step: ${KINDS.map((k) => `${k} ${mss(sp.byKind[k].workSec)}`).join(" · ")}`,
    `  cost by step: ${KINDS.map((k) => `${k} ${usd(sp.byKind[k].costUsd)}`).join(" · ")} · not linked ${usd(sp.notLinkedCostUsd)}${unknown}`,
    `  rework: ${pct(rw.workShare)} of work time (${mss(rw.workSec)}) · ${pct(rw.costShare)} of cost (${usd(rw.costUsd)})`,
    b.spent
      ? `  error budget: spent — ${(b.below as string[]).map((n) => LABEL[n]).join(", ")} below target; new features wait${based}`
      : `  error budget: ok — every measure meets its target${based}`,
    // The fixtures hold fewer than 3 finished runs per mode.
    `  norm: no norm yet (${m["norm"].runs} finished ${m["norm"].runs === 1 ? "run" : "runs"}, need 3)`,
    // The fixtures have no plan and no cell, so every committed task has an unknown size.
    `  time per committed task: ${["S", "M", "L"].map((s) => `${s} — (target ≤ ${m["sizeTime"][s].targetMin} min)`).join(" · ")} · unknown ${m["sizeTime"].unknown.medianMin.toFixed(1)} min (${m["sizeTime"].unknown.tasks} ${m["sizeTime"].unknown.tasks === 1 ? "task" : "tasks"})`,
  ];
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

describe("run --stats with the driver SLO", () => {
  it("slo1 AC-1: after the totals, the task block then the story block; waiting and running runs are left out", async () => {
    seed();
    const l = await text();
    const cost = l.findIndex((x) => x.startsWith("  cost:"));
    expect(cost).toBeGreaterThan(0);
    expect(l.slice(cost + 1, cost + 1 + TASK_BLOCK.length + STORY_BLOCK.length)).toEqual([...TASK_BLOCK, ...STORY_BLOCK]);
    // The Factory block (factory numbers) comes after the SLO blocks; the warning stays last.
    expect(l.slice(cost + 1 + TASK_BLOCK.length + STORY_BLOCK.length)).toEqual([
      "Factory · 3 runs (r-20261120-101500 to r-20261123-100000)",
      "  share without a human: answers: no data · 100% of runs without a human answer (3/3)",
      "  defects after merge (all releases): no data",
      "  owner minutes per change: 0.0 min (2 committed tasks)",
      `warning: ${RUN_WARNING}`,
    ]);
    // stats1 still counts the waiting and the running run; no window holds them.
    expect(l.some((x) => x.startsWith(TW) && x.includes("waiting"))).toBe(true);
    expect(l.some((x) => x.startsWith(TR) && x.includes("running"))).toBe(true);
  });

  it("slo1 AC-1: a run of one mode never counts in the other mode's block", async () => {
    seed();
    const j = await json();
    expect(j["slo"]["modes"]["task"]["runs"]).toBe(1);
    expect(j["slo"]["modes"]["story"]["runs"]).toBe(2);
    expect(j["slo"]["modes"]["task"]["measures"]["attemptsPerTask"]).toMatchObject({ sum: 1, of: 1 });
    expect(j["slo"]["modes"]["story"]["measures"]["attemptsPerTask"]).toMatchObject({ sum: 3, of: 2 });
  });

  it("slo1 AC-1: the --stats help text names the driver SLO", () => {
    const opt = program.commands.find((c) => c.name() === "run")?.options.find((o) => o.long === "--stats");
    expect(opt?.description).toBe("print counts and the driver SLO over every run in this repo; change nothing");
  });

  it("slo1 AC-9: --json is version 5 with the slo key, and the text holds the same numbers", async () => {
    seed();
    const j = await json();
    expect(j["version"]).toBe(6);
    for (const k of ["runs", "totals", "skipped", "warnings", "slo"]) expect(j).toHaveProperty(k);
    expect(j["warnings"]).toEqual([RUN_WARNING]);
    const t = j["slo"]["targets"];
    expect(t).toEqual(DEFAULTS);
    const l = await text();
    for (const mode of ["task", "story"]) {
      const expected = linesFromJson(mode, j["slo"]["modes"][mode], t);
      const i = l.indexOf(expected[0] as string);
      expect(i).toBeGreaterThan(0);
      expect(l.slice(i, i + expected.length)).toEqual(expected);
    }
    expect(j["slo"]["modes"]["story"]["split"]).toMatchObject({ notLinkedCostUsd: 0.2, costUnknownCalls: 0, runsUnknownSplit: 1 });
    expect(j["slo"]["modes"]["story"]["rework"]).toEqual({ workSec: 300, workShare: 0.23, costUsd: 0, costShare: 0 });
  });

  it("slo1 AC-10: driverTargets that is not an object gives the defaults and one warning before the run warnings", async () => {
    seed();
    const warning = "gates.json → driverTargets is not an object; using the defaults";
    for (const bad of ["null", "[1]", "\"x\"", "3"]) {
      putGates(`{"driverTargets": ${bad}}`);
      expect((await text()).filter((x) => x.startsWith("warning:"))).toEqual([`warning: ${warning}`, `warning: ${RUN_WARNING}`]);
      const j = await json();
      expect(j["warnings"]).toEqual([warning, RUN_WARNING]);
      expect(j["slo"]["targets"]).toEqual(DEFAULTS);
    }
  });

  it("slo1 AC-10: a field of a wrong type or out of range gives its default and a warning; good fields are used", async () => {
    seed();
    putGates(JSON.stringify({ driverTargets: { firstPass: 2, finished: 0.5, attemptsPerTask: 0.5, costPerTask: "1", noStop: -1 } }));
    const warnings = [
      "gates.json → driverTargets.firstPass 2 is not valid; using 0.75",
      "gates.json → driverTargets.noStop -1 is not valid; using 0.6",
      "gates.json → driverTargets.attemptsPerTask 0.5 is not valid; using 1.3",
      "gates.json → driverTargets.costPerTask \"1\" is not valid; using 2",
    ];
    const l = await text();
    expect(l.filter((x) => x.startsWith("warning:"))).toEqual([...warnings, RUN_WARNING].map((w) => `warning: ${w}`));
    expect(l).toContain("  finished 50% (1/2) · target ≥ 50% · ok");
    expect(l).toContain("  first pass 50% (1/2) · target ≥ 75% · below");
    const j = await json();
    expect(j["warnings"]).toEqual([...warnings, RUN_WARNING]);
    expect(j["slo"]["targets"]).toEqual({ ...DEFAULTS, finished: 0.5 });
  });

  it("slo1 AC-10: a missing, unreadable or non-JSON gates.json, or a missing key or field, gives the defaults with no warning", async () => {
    seed();
    const cases: (() => void)[] = [
      () => undefined,
      // A directory named gates.json cannot be read as a file, also as root.
      () => mkdirSync(join(dir, ".claude", "gates.json"), { recursive: true }),
      () => putGates("{not json"),
      () => putGates(JSON.stringify({ slo: {} })),
      () => putGates(JSON.stringify({ driverTargets: {} })),
    ];
    for (const prepare of cases) {
      rmSync(join(dir, ".claude", "gates.json"), { recursive: true, force: true });
      prepare();
      expect((await text()).filter((x) => x.startsWith("warning:"))).toEqual([`warning: ${RUN_WARNING}`]);
      const j = await json();
      expect(j["warnings"]).toEqual([RUN_WARNING]);
      expect(j["slo"]["targets"]).toEqual(DEFAULTS);
    }
  });

  it("slo1 AC-15: reading gates.json and progress.log changes nothing, takes no lock, starts no process", async () => {
    const marker = join(outside, "ran");
    const fake = join(outside, "claude");
    writeFileSync(fake, `#!/bin/sh\ntouch "${marker}"\nexit 1\n`);
    chmodSync(fake, 0o755);
    process.env["AGENT_STACK_CLAUDE"] = fake;
    seed(false);
    putGates(JSON.stringify({ driverTargets: { firstPass: 0.5 } }));
    const before = snapshot(dir);
    expect((await text()).some((x) => x.startsWith("driver SLO · task"))).toBe(true);
    expect((await json())["slo"]["targets"]["firstPass"]).toBe(0.5);
    expect(snapshot(dir)).toEqual(before);
    expect(existsSync(join(runs(), "lock"))).toBe(false);
    expect(existsSync(marker)).toBe(false);
  });

  it("slo1 AC-15: a value from gates.json or progress.log prints in text with each control character as ?", async () => {
    seed();
    putGates(JSON.stringify({ driverTargets: { costPerTask: "a\u009bb" } }));
    const l = await text();
    for (const line of l) expect(line).not.toMatch(CONTROL);
    expect(l).toContain("warning: gates.json → driverTargets.costPerTask \"a?b\" is not valid; using 2");
    expect((await json())["warnings"][0]).toBe("gates.json → driverTargets.costPerTask \"a\u009bb\" is not valid; using 2");
  });
});
