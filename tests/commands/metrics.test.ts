/**
 * driverout1 task 8: the cases of tests/run/metrics-command.test.ts and metrics2-command.test.ts about the three tables
 * that stay (evals, defects, health): a failed write, temp file plus rename, --out and the sources. The command still
 * writes the driver tables too until the removal, so each assertion looks at the three kept names only.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { metricsCommand, type MetricsFs, type MetricsOptions } from "../../src/commands/metrics.js";
import { toCsv } from "../../src/journal/csv.js";
import { DEFECTS_COLUMNS } from "../../src/journal/defects-table.js";
import { EVALS_COLUMNS } from "../../src/journal/evals-table.js";
import { HEALTH_COLUMNS } from "../../src/journal/health-table.js";

let dir: string;
let outside: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics-kept-"));
  outside = mkdtempSync(join(tmpdir(), "metrics-kept-out-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const metricsDir = (): string => join(dir, "docs", "metrics");
const FILES = ["evals.csv", "defects.csv", "health.csv"] as const;
const header = (cols: readonly string[]): string => toCsv(cols, []);
const read = (d: string, name: string): string => readFileSync(join(d, name), "utf8");
/** The lines and names that are about one of the three kept tables. */
const kept = (list: string[]): string[] => list.filter((l) => FILES.some((f) => l.includes(f)));
const wrote = (base: string): string[] => FILES.map((f) => `wrote ${join(base, f)} (0 rows)`);
const temps = (d: string): string[] => readdirSync(d).filter((n) => n.endsWith(".tmp"));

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
  it("metrics1 AC-1: --out creates a missing folder; a path outside the repo prints as given", async () => {
    const out = join(outside, "a", "b");
    const r = await call({ out });
    expect(r.code).toBe(0);
    expect(kept(r.out)).toEqual(wrote(out));
    expect(kept(readdirSync(out)).sort()).toEqual([...FILES].sort());
    expect(existsSync(metricsDir())).toBe(false);
  });

  it("metrics1 AC-1: a relative --out is taken from the repo and printed relative to it", async () => {
    const r = await call({ out: "m" });
    expect(r.code).toBe(0);
    expect(kept(r.out)).toEqual(wrote("m"));
    expect(existsSync(join(dir, "m", "evals.csv"))).toBe(true);
  });

  it("metrics1 AC-1: each file goes to a temp file in the same folder, then is renamed into place", async () => {
    const log: string[] = [];
    expect((await call({}, { fs: recordingFs(log) })).code).toBe(0);
    const writes = kept(log.filter((l) => l.startsWith("write ")));
    const renames = kept(log.filter((l) => l.startsWith("rename ")));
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
    writeFileSync(join(metricsDir(), "evals.csv"), "old\n");
    expect((await call()).code).toBe(0);
    expect(read(metricsDir(), "evals.csv")).toBe(header(EVALS_COLUMNS));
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
    putFile("evals/results/a.json", evalFile(1));
    mkdirSync(join(metricsDir(), "defects.csv", "busy"), { recursive: true });
    const r = await call();
    expect(r.code).toBe(1);
    expect(kept(r.out)).toEqual([`wrote ${join("docs", "metrics", "evals.csv")} (1 rows)`, `cannot write ${join("docs", "metrics", "defects.csv")}`]);
    expect(r.out.at(-1)).toBe(`cannot write ${join("docs", "metrics", "defects.csv")}`);
    expect(kept(readdirSync(metricsDir())).sort()).toEqual(["defects.csv", "evals.csv"]);
    expect(temps(metricsDir())).toEqual([]);
    expect(statSync(join(metricsDir(), "defects.csv")).isDirectory()).toBe(true);
    expect(read(metricsDir(), "evals.csv")).toContain("a.json");
  });

  it("metrics1 AC-11: a write that fails part way -> the temp file is removed, exit 1", async () => {
    const log: string[] = [];
    const real = recordingFs(log);
    const failing: MetricsFs = {
      ...real,
      writeFileSync: (p, d) => {
        if (p.includes("health.csv")) {
          fs.writeFileSync(p, d.slice(0, 3));
          throw new Error("ENOSPC: no space left on device");
        }
        real.writeFileSync(p, d);
      },
    };
    const r = await call({}, { fs: failing });
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe(`cannot write ${join("docs", "metrics", "health.csv")}`);
    expect(kept(readdirSync(metricsDir())).sort()).toEqual(["defects.csv", "evals.csv"]);
    expect(temps(metricsDir())).toEqual([]);
  });

  it("metrics2 AC-1: skipped lines come before the wrote lines, sources in the order evals, defects, health; --out is used", async () => {
    putFile("evals/results/bad.json", "{nope");
    putFile("docs/defects.md", DEFECT_HEAD + defectRow("x"));
    putFile(".claude/tmp/health.jsonl", "[]\n");
    const out = join(outside, "m");
    const r = await call({ out });
    expect(r.code).toBe(0);
    expect(r.out.slice(0, 3)).toEqual([
      "skipped: evals/results/bad.json — not JSON",
      "skipped: docs/defects.md:3 — not a defect row",
      "skipped: .claude/tmp/health.jsonl:1 — not a health line",
    ]);
    expect(kept(r.out.slice(3))).toEqual(wrote(out));
    expect(kept(readdirSync(out)).sort()).toEqual([...FILES].sort());
    expect(existsSync(metricsDir())).toBe(false);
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
});
