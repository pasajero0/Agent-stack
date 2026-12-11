import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { tmpdir } from "node:os";
import { metricsCommand, type MetricsFs, type MetricsOptions } from "../../src/commands/metrics.js";
import { toCsv } from "../../src/run/reports/metrics/csv.js";
import { commitLines } from "../../src/run/adapters/git/git.js";
import { RUNS_COLUMNS, runsRows } from "../../src/run/reports/metrics/runs-table.js";
import { STEPS_COLUMNS, stepsRows } from "../../src/run/reports/metrics/steps-table.js";
import { STOPS_COLUMNS } from "../../src/run/reports/metrics/stops-table.js";
import { collectStats } from "../../src/run/reports/stats/collect.js";

let dir: string;
let outside: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics-command-"));
  outside = mkdtempSync(join(tmpdir(), "metrics-command-out-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const runs = (): string => join(dir, ".claude", "tmp", "runs");
const metricsDir = (): string => join(dir, "docs", "metrics");
const FILES = ["runs.csv", "steps.csv", "stops.csv", "gates.csv", "calls.csv", "evals.csv", "defects.csv", "health.csv", "tasks.csv"] as const;
/** The wrote lines of the five tables metrics2 added and of tasks.csv (0.6.10), each with no rows, under `base`. */
const extraWrote = (base: string): string[] => FILES.slice(3).map((f) => `wrote ${join(base, f)} (0 rows)`);
const header = (cols: readonly string[]): string => toCsv(cols, []);

function runFile(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: "s1", stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0.5, costUnknownCalls: 0, calls: 1, fuse: "off", card: null,
    steps: [{ step: "implement:T1", start: "2026-11-20T10:15:00.000Z", end: "2026-11-20T10:20:00.000Z" }],
    estimateSec: null, ...over,
  };
}

function putRun(id: string, over: Record<string, unknown> = {}): void {
  const d = join(runs(), id);
  mkdirSync(join(d, "calls"), { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...runFile(id, over), names: "jira" }));
}

/** A live run: status running and a lock that names it with this (alive) process. */
function putLive(id: string): void {
  putRun(id, { status: "running", next: "implement:T1", steps: [{ step: "implement:T1", start: "2026-11-21T08:30:00.000Z", end: null }] });
  writeFileSync(join(runs(), "lock"), JSON.stringify({ id, pid: process.pid }));
}

async function call(options: MetricsOptions = {}, extra: { now?: Date; fs?: MetricsFs } = {}): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await metricsCommand(options, { projectDir: dir, out: (l) => out.push(l), ...extra });
  return { code, out };
}

const read = (d: string, name: string): string => readFileSync(join(d, name), "utf8");

/** Every file under `root` with its sha256; folders by name. */
function hashes(root: string): string[] {
  const lines: string[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const s = statSync(p);
      if (s.isDirectory()) {
        lines.push(`${relative(root, p)}/`);
        walk(p);
      } else lines.push(`${relative(root, p)} ${createHash("sha256").update(readFileSync(p)).digest("hex")} ${s.mtimeMs}`);
    }
  };
  walk(root);
  return lines;
}

/** The real fs, with every call written to `log`. */
function recordingFs(log: string[]): MetricsFs {
  return {
    mkdirSync: (p, o) => {
      log.push(`mkdir ${p}`);
      fs.mkdirSync(p, o);
    },
    writeFileSync: (p, d) => {
      log.push(`write ${p}`);
      fs.writeFileSync(p, d);
    },
    renameSync: (a, b) => {
      log.push(`rename ${a} ${b}`);
      fs.renameSync(a, b);
    },
    rmSync: (p, o) => {
      log.push(`rm ${p}`);
      fs.rmSync(p, o);
    },
  };
}

describe("agent-stack metrics command", () => {
  it("metrics1 AC-1: writes the three files into docs/metrics, prints the wrote lines, exit 0", async () => {
    putRun("r-20261120-101500");
    const r = await call();
    expect(r).toEqual({
      code: 0,
      out: [
        `wrote ${join("docs", "metrics", "runs.csv")} (1 rows)`,
        `wrote ${join("docs", "metrics", "steps.csv")} (1 rows)`,
        `wrote ${join("docs", "metrics", "stops.csv")} (0 rows)`,
        ...extraWrote(join("docs", "metrics")),
      ],
    });
    const stats = collectStats(dir, new Date());
    expect(read(metricsDir(), "runs.csv")).toBe(toCsv(RUNS_COLUMNS, runsRows(stats.runs, (c) => commitLines(dir, c))));
    expect(read(metricsDir(), "steps.csv")).toBe(toCsv(STEPS_COLUMNS, stepsRows(dir, stats.runs)));
    expect(read(metricsDir(), "stops.csv")).toBe(header(STOPS_COLUMNS));
    expect(readdirSync(metricsDir()).sort()).toEqual([...FILES].sort());
  });

  it("metrics1 AC-1: --out creates a missing folder; a path outside the repo prints as given", async () => {
    putRun("r-20261120-101500");
    const out = join(outside, "a", "b");
    const r = await call({ out });
    expect(r.code).toBe(0);
    expect(r.out).toEqual([
      `wrote ${join(out, "runs.csv")} (1 rows)`,
      `wrote ${join(out, "steps.csv")} (1 rows)`,
      `wrote ${join(out, "stops.csv")} (0 rows)`,
      ...extraWrote(out),
    ]);
    expect(readdirSync(out).sort()).toEqual([...FILES].sort());
    expect(existsSync(metricsDir())).toBe(false);
  });

  it("metrics1 AC-1: a relative --out is taken from the repo and printed relative to it", async () => {
    const r = await call({ out: "m" });
    expect(r.code).toBe(0);
    expect(r.out[0]).toBe(`wrote ${join("m", "runs.csv")} (0 rows)`);
    expect(existsSync(join(dir, "m", "runs.csv"))).toBe(true);
  });

  it("metrics1 AC-1: each file goes to a temp file in the same folder, then is renamed into place", async () => {
    putRun("r-20261120-101500");
    const log: string[] = [];
    expect((await call({}, { fs: recordingFs(log) })).code).toBe(0);
    const writes = log.filter((l) => l.startsWith("write "));
    const renames = log.filter((l) => l.startsWith("rename "));
    expect(writes).toHaveLength(FILES.length);
    expect(renames).toHaveLength(FILES.length);
    FILES.forEach((name, i) => {
      const target = join(metricsDir(), name);
      const tmp = (writes[i] as string).slice("write ".length);
      expect(dirname(tmp)).toBe(metricsDir());
      expect(tmp).not.toBe(target);
      expect(renames[i]).toBe(`rename ${tmp} ${target}`);
      expect(log.indexOf(writes[i] as string)).toBeLessThan(log.indexOf(renames[i] as string));
    });
  });

  it("metrics1 AC-1: files that exist are replaced", async () => {
    mkdirSync(metricsDir(), { recursive: true });
    writeFileSync(join(metricsDir(), "runs.csv"), "old\n");
    expect((await call()).code).toBe(0);
    expect(read(metricsDir(), "runs.csv")).toBe(header(RUNS_COLUMNS));
  });

  it("metrics1 AC-8: no runs folder -> header-only files, exit 0", async () => {
    const r = await call();
    expect(r.code).toBe(0);
    expect(r.out).toEqual([
      `wrote ${join("docs", "metrics", "runs.csv")} (0 rows)`,
      `wrote ${join("docs", "metrics", "steps.csv")} (0 rows)`,
      `wrote ${join("docs", "metrics", "stops.csv")} (0 rows)`,
      ...extraWrote(join("docs", "metrics")),
    ]);
    expect(read(metricsDir(), "runs.csv")).toBe(header(RUNS_COLUMNS));
    expect(read(metricsDir(), "steps.csv")).toBe(header(STEPS_COLUMNS));
    expect(read(metricsDir(), "stops.csv")).toBe(header(STOPS_COLUMNS));
  });

  it("metrics1 AC-8: no counted run (only skipped folders) -> header-only files and the skipped lines", async () => {
    mkdirSync(join(runs(), "not-a-run"), { recursive: true });
    mkdirSync(join(runs(), "r-20261120-090000"), { recursive: true });
    const r = await call();
    expect(r.code).toBe(0);
    expect(r.out.slice(0, 2)).toEqual([
      "skipped: not-a-run — not a run id",
      "skipped: r-20261120-090000 — run.json is missing",
    ]);
    expect(r.out.slice(2)).toHaveLength(FILES.length);
    expect(read(metricsDir(), "runs.csv")).toBe(header(RUNS_COLUMNS));
    expect(read(metricsDir(), "steps.csv")).toBe(header(STEPS_COLUMNS));
    expect(read(metricsDir(), "stops.csv")).toBe(header(STOPS_COLUMNS));
  });

  it("metrics1 AC-8: a live run and a skipped run are left out with their lines; other runs are written", async () => {
    putRun("r-20261120-101500");
    putLive("r-20261121-083000");
    mkdirSync(join(runs(), "r-20261122-090000"), { recursive: true });
    writeFileSync(join(runs(), "r-20261122-090000", "run.json"), "{broken");
    const r = await call();
    expect(r.code).toBe(0);
    expect(r.out[0]).toBe("left out: r-20261121-083000 is live");
    expect(r.out[1]).toMatch(/^skipped: r-20261122-090000 — run\.json is malformed: /);
    expect(r.out.slice(2)).toEqual([
      `wrote ${join("docs", "metrics", "runs.csv")} (1 rows)`,
      `wrote ${join("docs", "metrics", "steps.csv")} (1 rows)`,
      `wrote ${join("docs", "metrics", "stops.csv")} (0 rows)`,
      ...extraWrote(join("docs", "metrics")),
    ]);
    for (const name of FILES) {
      expect(read(metricsDir(), name)).not.toContain("r-20261121-083000");
      expect(read(metricsDir(), name)).not.toContain("r-20261122-090000");
    }
    expect(read(metricsDir(), "runs.csv")).toContain("r-20261120-101500");
  });

  it("metrics1 AC-8: an interrupted run (running, no live lock) is counted", async () => {
    putRun("r-20261121-083000", { status: "running", next: "implement:T1" });
    const r = await call();
    expect(r.out).not.toContain("left out: r-20261121-083000 is live");
    expect(read(metricsDir(), "runs.csv")).toContain("r-20261121-083000");
  });

  it("metrics1 AC-11: cannot create the out folder -> 'cannot write <path>', exit 1", async () => {
    writeFileSync(join(outside, "file"), "x");
    const out = join(outside, "file", "m");
    const r = await call({ out });
    expect(r).toEqual({ code: 1, out: [`cannot write ${out}`] });
  });

  it("metrics1 AC-11: cannot create docs/metrics inside the repo -> the path is relative", async () => {
    writeFileSync(join(dir, "docs"), "x");
    const r = await call();
    expect(r).toEqual({ code: 1, out: [`cannot write ${join("docs", "metrics")}`] });
  });

  it("metrics1 AC-11: a file that cannot be renamed into place -> its temp file is removed; files already renamed stay", async () => {
    putRun("r-20261120-101500");
    mkdirSync(join(metricsDir(), "steps.csv", "busy"), { recursive: true });
    const r = await call();
    expect(r).toEqual({
      code: 1,
      out: [`wrote ${join("docs", "metrics", "runs.csv")} (1 rows)`, `cannot write ${join("docs", "metrics", "steps.csv")}`],
    });
    expect(readdirSync(metricsDir()).sort()).toEqual(["runs.csv", "steps.csv"]);
    expect(statSync(join(metricsDir(), "steps.csv")).isDirectory()).toBe(true);
    expect(read(metricsDir(), "runs.csv")).toContain("r-20261120-101500");
  });

  it("metrics1 AC-11: a write that fails part way -> the temp file is removed, exit 1", async () => {
    const log: string[] = [];
    const real = recordingFs(log);
    const failing: MetricsFs = {
      ...real,
      writeFileSync: (p, d) => {
        if (p.includes("stops.csv")) {
          fs.writeFileSync(p, d.slice(0, 3));
          throw new Error("ENOSPC: no space left on device");
        }
        real.writeFileSync(p, d);
      },
    };
    const r = await call({}, { fs: failing });
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe(`cannot write ${join("docs", "metrics", "stops.csv")}`);
    expect(readdirSync(metricsDir()).sort()).toEqual(["runs.csv", "steps.csv"]);
  });

  it("metrics1 AC-12: two runs give byte-equal files, also with a different time now", async () => {
    putRun("r-20261120-101500");
    putRun("r-20261121-083000", {
      status: "waiting", next: "gate:limit", limitReason: "attempts",
      steps: [
        { step: "implement:T1", start: "2026-11-21T08:30:00.000Z", end: "2026-11-21T08:40:00.000Z" },
        { step: "gate:limit", start: "2026-11-21T08:40:00.000Z", end: null },
      ],
    });
    const a = join(outside, "a");
    const b = join(outside, "b");
    expect((await call({ out: a }, { now: new Date("2026-11-21T09:00:00Z") })).code).toBe(0);
    expect((await call({ out: b }, { now: new Date("2026-12-25T00:00:00Z") })).code).toBe(0);
    expect((await call({ out: b })).code).toBe(0);
    for (const name of FILES) expect(readFileSync(join(b, name))).toEqual(readFileSync(join(a, name)));
  });

  it("metrics1 AC-14: changes no file under .claude/tmp/runs and takes no lock", async () => {
    putRun("r-20261120-101500");
    putRun("r-20261121-083000", { status: "waiting", next: "gate:limit" });
    writeFileSync(join(runs(), "r-20261120-101500", "progress.log"), "2026-11-20T10:16:00.000Z\timplement:T1\t· Read a.ts\n");
    mkdirSync(join(runs(), "not-a-run"));
    const before = hashes(runs());
    expect((await call()).code).toBe(0);
    expect((await call({ out: join(outside, "m") })).code).toBe(0);
    expect(hashes(runs())).toEqual(before);
    expect(existsSync(join(runs(), "lock"))).toBe(false);
  });

  it("metrics1 AC-14: with a live run, its lock and records stay as they were", async () => {
    putRun("r-20261120-101500");
    putLive("r-20261121-083000");
    const before = hashes(runs());
    expect((await call()).code).toBe(0);
    expect(hashes(runs())).toEqual(before);
  });

  it("metrics1 NFR: 100 runs with 40 call files of about 20 KB and a 500-line progress.log end in under 3 s", async () => {
    const result = (n: number): string =>
      JSON.stringify({
        argv: ["claude"], exitCode: 0, pad: "x".repeat(20_000),
        result: { type: "result", subtype: "success", is_error: false, num_turns: 2, total_cost_usd: 0.01 * n,
          usage: { input_tokens: n, output_tokens: 2 * n, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 },
          structured_output: { status: "DONE" } },
      });
    const t0 = Date.parse("2026-11-20T10:00:00.000Z");
    const at = (sec: number): string => new Date(t0 + sec * 1000).toISOString();
    for (let i = 0; i < 100; i++) {
      const id = `r-20261120-10${String(i).padStart(4, "0")}`;
      putRun(id, {
        calls: 40,
        steps: [
          { step: "implement:T1", start: at(0), end: at(1000) },
          { step: "review:T1", start: at(1000), end: at(2000) },
        ],
      });
      const d = join(runs(), id);
      for (let n = 1; n <= 40; n++) writeFileSync(join(d, "calls", `${n}-implement.json`), result(n));
      const lines: string[] = [];
      for (let k = 0; k < 500; k++) {
        const step = k < 250 ? "implement:T1" : "review:T1";
        const text = k % 12 === 0 && k / 12 < 40 ? `-> implement T1 · call ${k / 12 + 1} ...` : k % 3 === 0 ? `· Read src/f${k}.ts` : `line ${k}`;
        lines.push(`${at(k * 3)}\t${step}\t${text}\n`);
      }
      writeFileSync(join(d, "progress.log"), lines.join(""));
    }
    const start = Date.now();
    const r = await call({ out: join(outside, "m") });
    expect(r.code).toBe(0);
    expect(Date.now() - start).toBeLessThan(3000);
    expect(r.out[1]).toBe(`wrote ${join(outside, "m", "steps.csv")} (200 rows)`);
  }, 60_000);
});
