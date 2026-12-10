import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { tmpdir } from "node:os";
import { metricsCommand, type MetricsFs, type MetricsOptions } from "../../src/commands/metrics.js";
import { toCsv } from "../../src/run/reports/metrics/csv.js";
import { CALLS_COLUMNS } from "../../src/run/reports/metrics/calls-table.js";
import { DEFECTS_COLUMNS } from "../../src/run/reports/metrics/defects-table.js";
import { EVALS_COLUMNS } from "../../src/run/reports/metrics/evals-table.js";
import { GATES_COLUMNS } from "../../src/run/reports/metrics/gates-table.js";
import { HEALTH_COLUMNS } from "../../src/run/reports/metrics/health-table.js";

let dir: string;
let outside: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics2-command-"));
  outside = mkdtempSync(join(tmpdir(), "metrics2-command-out-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const runs = (): string => join(dir, ".claude", "tmp", "runs");
const metricsDir = (): string => join(dir, "docs", "metrics");
const FILES = ["runs.csv", "steps.csv", "stops.csv", "gates.csv", "calls.csv", "evals.csv", "defects.csv", "health.csv", "tasks.csv"] as const;
const header = (cols: readonly string[]): string => toCsv(cols, []);
const read = (d: string, name: string): string => readFileSync(join(d, name), "utf8");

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

function putFile(rel: string, text: string): void {
  const p = join(dir, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}

const DEFECT_HEAD = "| # | Date | A | B | Class | Cause | C | Closed by | Guarded |\n|---|---|---|---|---|---|---|---|---|\n";
const defectRow = (n: number | string): string => `| ${n} | 2026-11-01 | a | b | spec | cause | c | 0.5.4: fix | yes |\n`;
const healthLine = (n: number): string => JSON.stringify({ at: "2026-11-20T10:00:00Z", sha: "abc", run: "r1", metrics: { a: n, b: 2 }, limits: { a: 10 }, broken: [] });
const evalFile = (n: number): string =>
  JSON.stringify({ version: 1, startedAt: `2026-11-${String(10 + (n % 10)).padStart(2, "0")}T10:00:00Z`, k: 1, totals: { tasks: 2, tries: 2, pass1: 1, passK: 1, costUsd: 0.1 } });

async function call(options: MetricsOptions = {}, extra: { fs?: MetricsFs } = {}): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await metricsCommand(options, { projectDir: dir, out: (l) => out.push(l), ...extra });
  return { code, out };
}

/** Every file under `root` with its sha256; folders by name. Missing root gives no lines. */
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
  if (fs.existsSync(root)) walk(root);
  return lines;
}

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

describe("agent-stack metrics command, metrics2", () => {
  it("metrics2 AC-1: writes the eight files into docs/metrics, prints the wrote lines in order, exit 0", async () => {
    putRun("r-20261120-101500");
    const r = await call();
    expect(r.code).toBe(0);
    expect(r.out).toHaveLength(9);
    FILES.forEach((name, i) => expect(r.out[i]).toMatch(new RegExp(`^wrote ${join("docs", "metrics", name).replace(".", "\\.")} \\(\\d+ rows\\)$`)));
    expect(readdirSync(metricsDir()).sort()).toEqual([...FILES].sort());
    expect(read(metricsDir(), "gates.csv")).toBe(header(GATES_COLUMNS));
    expect(read(metricsDir(), "evals.csv")).toBe(header(EVALS_COLUMNS));
    expect(read(metricsDir(), "defects.csv")).toBe(header(DEFECTS_COLUMNS));
    expect(read(metricsDir(), "health.csv")).toBe(header(HEALTH_COLUMNS));
    expect(read(metricsDir(), "calls.csv")).toBe(header(CALLS_COLUMNS));
  });

  it("metrics2 AC-1: each of the eight files goes to a temp file in the same folder, then is renamed into place", async () => {
    putRun("r-20261120-101500");
    const log: string[] = [];
    expect((await call({}, { fs: recordingFs(log) })).code).toBe(0);
    const writes = log.filter((l) => l.startsWith("write "));
    const renames = log.filter((l) => l.startsWith("rename "));
    expect(writes).toHaveLength(9);
    expect(renames).toHaveLength(9);
    FILES.forEach((name, i) => {
      const target = join(metricsDir(), name);
      const tmp = (writes[i] as string).slice("write ".length);
      expect(dirname(tmp)).toBe(metricsDir());
      expect(tmp).not.toBe(target);
      expect(renames[i]).toBe(`rename ${tmp} ${target}`);
      expect(log.indexOf(writes[i] as string)).toBeLessThan(log.indexOf(renames[i] as string));
    });
  });

  it("metrics2 AC-1: skipped lines come before the wrote lines, sources in the order evals, defects, health; --out is used", async () => {
    mkdirSync(join(runs(), "not-a-run"), { recursive: true });
    putRun("r-20261121-083000", { status: "running", next: "implement:T1" });
    putFile("evals/results/bad.json", "{nope");
    putFile("docs/defects.md", DEFECT_HEAD + defectRow("x"));
    putFile(".claude/tmp/health.jsonl", "[]\n");
    // A live run needs a lock that names this process.
    writeFileSync(join(runs(), "lock"), JSON.stringify({ id: "r-20261121-083000", pid: process.pid }));
    const out = join(outside, "m");
    const r = await call({ out });
    expect(r.code).toBe(0);
    expect(r.out.slice(0, 5)).toEqual([
      "left out: r-20261121-083000 is live",
      "skipped: not-a-run — not a run id",
      "skipped: evals/results/bad.json — not JSON",
      "skipped: docs/defects.md:3 — not a defect row",
      "skipped: .claude/tmp/health.jsonl:1 — not a health line",
    ]);
    expect(r.out.slice(5)).toEqual(FILES.map((n) => `wrote ${join(out, n)} (0 rows)`));
    expect(readdirSync(out).sort()).toEqual([...FILES].sort());
    expect(fs.existsSync(metricsDir())).toBe(false);
  });

  it("metrics2 AC-13: missing sources -> header-only evals, defects and health files, no skipped line", async () => {
    const r = await call();
    expect(r.code).toBe(0);
    expect(r.out.every((l) => l.startsWith("wrote "))).toBe(true);
    expect(read(metricsDir(), "evals.csv")).toBe(header(EVALS_COLUMNS));
    expect(read(metricsDir(), "defects.csv")).toBe(header(DEFECTS_COLUMNS));
    expect(read(metricsDir(), "health.csv")).toBe(header(HEALTH_COLUMNS));
  });

  it("metrics2 AC-13: one bad entry per source -> one skipped line each, the other rows are kept", async () => {
    putFile("evals/results/a.json", evalFile(1));
    putFile("evals/results/b.json", JSON.stringify({ version: 2 }));
    putFile("docs/defects.md", DEFECT_HEAD + defectRow(1) + "| 2 | too few |\n" + defectRow(3));
    putFile(".claude/tmp/health.jsonl", `${healthLine(1)}\n\nnot json\n${healthLine(2)}\n`);
    const r = await call();
    expect(r.code).toBe(0);
    expect(r.out.slice(0, 3)).toEqual([
      "skipped: evals/results/b.json — unknown version",
      "skipped: docs/defects.md:4 — not a defect row",
      "skipped: .claude/tmp/health.jsonl:3 — not a health line",
    ]);
    expect(r.out).toHaveLength(3 + 9);
    expect(r.out).toContain(`wrote ${join("docs", "metrics", "evals.csv")} (1 rows)`);
    expect(r.out).toContain(`wrote ${join("docs", "metrics", "defects.csv")} (2 rows)`);
    expect(r.out).toContain(`wrote ${join("docs", "metrics", "health.csv")} (4 rows)`);
  });

  it("metrics2 AC-13: a results file with no totals gives empty cells, not a skip", async () => {
    putFile("evals/results/a.json", JSON.stringify({ version: 1, commit: null }));
    const r = await call();
    expect(r.out.some((l) => l.startsWith("skipped:"))).toBe(false);
    expect(r.out).toContain(`wrote ${join("docs", "metrics", "evals.csv")} (1 rows)`);
  });

  it("metrics2 AC-14: no file under the runs folder or the sources changes; two runs give byte-equal files", async () => {
    putRun("r-20261120-101500");
    putRun("r-20261121-083000", { status: "waiting", next: "gate:limit" });
    putFile("evals/results/a.json", evalFile(1));
    putFile("evals/results/bad.json", "{nope");
    putFile("docs/defects.md", DEFECT_HEAD + defectRow(1));
    putFile(".claude/tmp/health.jsonl", `${healthLine(1)}\n`);
    const watched = (): string[] => [
      ...hashes(runs()),
      ...hashes(join(dir, "evals", "results")),
      ...hashes(join(dir, "docs")).filter((l) => l.startsWith("defects.md ")),
      ...hashes(join(dir, ".claude", "tmp")).filter((l) => l.startsWith("health.jsonl ")),
    ];
    const before = watched();
    expect(before.length).toBeGreaterThan(4);
    const a = join(outside, "a");
    const b = join(outside, "b");
    expect((await call({ out: a })).code).toBe(0);
    expect((await call({ out: b })).code).toBe(0);
    expect(watched()).toEqual(before);
    for (const name of FILES) expect(readFileSync(join(b, name))).toEqual(readFileSync(join(a, name)));
  });

  it("metrics2 NFR: 100 runs x 40 calls, 50 results files, 200 defects and 5000 health lines end in under 4 s", async () => {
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
    for (let n = 0; n < 50; n++) putFile(`evals/results/e${String(n).padStart(2, "0")}.json`, evalFile(n));
    let defects = DEFECT_HEAD;
    for (let n = 1; n <= 200; n++) defects += defectRow(n);
    putFile("docs/defects.md", defects);
    const health: string[] = [];
    for (let n = 0; n < 5000; n++) health.push(healthLine(n));
    putFile(".claude/tmp/health.jsonl", `${health.join("\n")}\n`);
    const start = Date.now();
    const r = await call({ out: join(outside, "m") });
    expect(r.code).toBe(0);
    expect(Date.now() - start).toBeLessThan(4000);
    expect(r.out).toContain(`wrote ${join(outside, "m", "calls.csv")} (4000 rows)`);
    expect(r.out).toContain(`wrote ${join(outside, "m", "evals.csv")} (50 rows)`);
    expect(r.out).toContain(`wrote ${join(outside, "m", "defects.csv")} (200 rows)`);
    expect(r.out).toContain(`wrote ${join(outside, "m", "health.csv")} (10000 rows)`);
  }, 60_000);
});
