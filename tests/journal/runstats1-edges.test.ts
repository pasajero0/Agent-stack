import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "runstats1-edges-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const RUNS = join(".claude", "tmp", "workflow-runs");
const T = "2026-12-03T10:00:00.000Z";
const step = (workflow: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ type: "step", time: T, workflow, step: "code", attempt: 1, seconds: 5, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null, ...extra });
const answer = (workflow: string, kind: string): string => JSON.stringify({ type: "answer", time: T, workflow, kind });
const lines = (...l: string[]): string => `${l.join("\n")}\n`;

function journal(id: string, text: string): void {
  const d = join(dir, RUNS, id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), text);
}
async function run(csv?: string): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await statsCommand(csv === undefined ? {} : { csv }, { projectDir: dir, out: (l) => out.push(l) });
  return { code, out };
}

describe("runstats1 edges", () => {
  it("runstats1 AC-13: with no counted run, the left out and skipped lines come before the one line", async () => {
    journal("r-20261203-100000", "garbage\n");
    journal("old-run", lines(step("task")));
    const { code, out } = await run();
    expect(code).toBe(0);
    expect(out).toEqual([
      "skipped line: r-20261203-100000/journal.jsonl:1: not JSON",
      expect.stringMatching(/^left out: old-run — /),
      "left out: r-20261203-100000 — no valid line",
      "no runs of the runner in .claude/tmp/workflow-runs/",
    ]);
  });

  it("runstats1 AC-13: a runs folder that is a file is like a missing one, with a line that says it", async () => {
    mkdirSync(join(dir, ".claude", "tmp"), { recursive: true });
    writeFileSync(join(dir, RUNS), "x");
    const { code, out } = await run();
    expect(code).toBe(0);
    expect(out).toEqual(["left out: .claude/tmp/workflow-runs — not a folder", "no runs of the runner in .claude/tmp/workflow-runs/"]);
  });

  it("runstats1 AC-13: a journal.jsonl that is a folder is left out with a reason, no crash", async () => {
    journal("r-20261203-100000", lines(step("task"), answer("task", "done")));
    mkdirSync(join(dir, RUNS, "r-20261203-110000", "journal.jsonl"), { recursive: true });
    const { code, out } = await run();
    expect(code).toBe(0);
    expect(out[0]).toBe("runs of the runner: 1");
    expect(out).toContain("left out: r-20261203-110000 — journal.jsonl is not a regular file");
  });

  it("runstats1 AC-13: a journal with only a start line is a run whose end is open, with the workflow of the line", async () => {
    journal("r-20261203-100000", lines(JSON.stringify({ type: "start", time: T, workflow: "task" })));
    journal("r-20261203-110000", lines(JSON.stringify({ type: "start", time: T })));
    const csv = join(dir, "out.csv");
    const { code, out } = await run(csv);
    expect(code).toBe(0);
    expect(out[0]).toBe("runs of the runner: 2");
    expect(out.some((l) => /^task\s+1\s+0\/1/.test(l))).toBe(true);
    expect(out.some((l) => /^unknown workflow\s+1\s+0\/1/.test(l))).toBe(true);
    expect(out.some((l) => l.startsWith("left out:"))).toBe(false);
    expect(readFileSync(csv, "utf8").split("\n").slice(1, 3)).toEqual([
      "r-20261203-100000,task,open,0,0,0,0.00,0,0,0,0,0,0,0.0,0",
      "r-20261203-110000,unknown workflow,open,0,0,0,0.00,0,0,0,0,0,0,0.0,0",
    ]);
  });

  it("runstats1 AC-13: links go through the same list as folders: name form, then --since, then A to Z", async () => {
    journal("r-20261203-100000", lines(step("task"), answer("task", "done")));
    mkdirSync(join(dir, RUNS, "r-20261203-090000"));
    const target = join(dir, RUNS, "r-20261203-100000");
    for (const name of ["r-20261203-120000", "zz-link", "r-20261101-100000", "r-20261203-110000"]) symlinkSync(target, join(dir, RUNS, name));
    const out: string[] = [];
    await statsCommand({ since: "2026-12-01" }, { projectDir: dir, out: (l) => out.push(l) });
    const left = out.filter((l) => l.startsWith("left out:"));
    expect(left).toEqual([
      "left out: r-20261203-090000 — no journal.jsonl",
      "left out: r-20261203-110000 — a symbolic link",
      "left out: r-20261203-120000 — a symbolic link",
      "left out: zz-link — name is not of the form r-YYYYMMDD-hhmmss",
    ]);
    expect(out.join("\n")).not.toContain("r-20261101-100000");
  });

  it("runstats1 AC-13: a symbolic link in the runs folder is left out with a line that says it", async () => {
    journal("r-20261203-100000", lines(step("task"), answer("task", "done")));
    symlinkSync(join(dir, RUNS, "r-20261203-100000"), join(dir, RUNS, "r-20261203-120000"));
    const { out } = await run();
    expect(out).toContain("left out: r-20261203-120000 — a symbolic link");
    expect(out[0]).toBe("runs of the runner: 1");
  });

  it("runstats1 AC-1: a workflow named all is printed as all (workflow), beside the row all", async () => {
    journal("r-20261203-100000", lines(step("all"), answer("all", "done")));
    journal("r-20261203-110000", lines(step("beta"), answer("beta", "done")));
    const { out } = await run();
    const rows = out.slice(2, 5).map((l) => l.split(/\s{2,}/)[0]);
    expect(rows).toEqual(["all (workflow)", "beta", "all"]);
    expect(out).toContain("  all (workflow): code 1/1 (100%)");
  });

  it("runstats1 AC-9: the CSV quotes a field with a comma, a quote or a line end", async () => {
    journal("r-20261203-100000", lines(step('a,b "c"\nd'), answer('a,b "c"\nd', "done")));
    const csv = join(dir, "q.csv");
    await run(csv);
    const text = readFileSync(csv, "utf8");
    expect(text.split("\n").slice(1).join("\n")).toBe('r-20261203-100000,"a,b ""c""\nd",done,0,5,0,0.00,0,0,0,0,0,0,0.1,1\n');
  });

  it("runstats1 AC-6: the words are 1 step and 2 steps", async () => {
    journal("r-20261203-100000", lines(step("task", { role: "r", cost: 1, calls: null }), answer("task", "done")));
    journal("r-20261203-110000", lines(step("docs", { role: "r", cost: null, calls: null }), step("docs", { role: "w", cost: null, calls: null }), answer("docs", "done")));
    const { out } = await run();
    expect(out.find((l) => l.startsWith("docs "))).toContain("unknown (2 steps)");
    expect(out.find((l) => l.startsWith("task "))).toContain("unknown (1 step)");
    expect(out.some((l) => l.startsWith("unknown cost: 3 steps ("))).toBe(true);
    expect(out.join("\n")).not.toMatch(/step\(s\)|\b1 steps/);
  });

  it("runstats1 AC-6: one step of unknown cost is named as 1 step", async () => {
    journal("r-20261203-100000", lines(step("task", { role: "r", cost: 1, calls: null }), answer("task", "done")));
    const { out } = await run();
    expect(out).toContain("unknown cost: 1 step (r-20261203-100000 code)");
  });
});
