import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "runstats1-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const step = (workflow: string, name: string, attempt: number, outcome: string): string =>
  JSON.stringify({ type: "step", time: "2026-12-03T10:00:00.000Z", workflow, step: name, attempt, seconds: 5, outcome, role: null, model: null, commit: null, cost: null, calls: null });
const answer = (workflow: string, kind: string, name?: string): string =>
  JSON.stringify({ type: "answer", time: "2026-12-03T10:05:00.000Z", workflow, kind, ...(name === undefined ? {} : { name }) });

function journal(id: string, text: string): void {
  const d = join(dir, ".claude", "tmp", "workflow-runs", id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), text);
}
const lines = (...l: string[]): string => `${l.join("\n")}\n`;

async function run(since?: string): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await statsCommand(since === undefined ? {} : { since }, { projectDir: dir, out: (l) => out.push(l) });
  return { code, out };
}
const row = (out: string[], name: string): string => out.find((l) => l.startsWith(`${name} `)) ?? "";

describe("runstats1 stats", () => {
  it("runstats1 AC-1: prints runs and the share of done for each workflow and all", async () => {
    journal("r-20261203-100000", lines(step("task", "implement", 1, "ok"), answer("task", "done")));
    journal("r-20261203-110000", lines(step("task", "implement", 1, "ok"), answer("task", "aborted")));
    journal("r-20261203-120000", lines(step("task", "implement", 1, "ok")));
    journal("r-20261203-130000", lines(step("docs", "write", 1, "ok"), answer("docs", "done")));
    const { code, out } = await run();
    expect(code).toBe(0);
    expect(out[0]).toBe("runs of the runner: 4");
    expect(row(out, "task")).toContain("1/3 (33%)");
    expect(row(out, "docs")).toContain("1/1 (100%)");
    expect(row(out, "all")).toContain("2/4 (50%)");
    expect(out[1]).toMatch(/^workflow\s+runs\s+done\s+no stop\s+stops/);
  });

  it("runstats1 AC-1: the rows are the workflows A to Z, then all, whatever the order of the runs", async () => {
    journal("r-20261203-100000", lines(step("zeta", "implement", 1, "ok"), answer("zeta", "done")));
    journal("r-20261203-110000", lines(step("beta", "implement", 1, "ok"), answer("beta", "done")));
    journal("r-20261203-120000", lines(step("alpha", "implement", 1, "ok"), answer("alpha", "done")));
    const { out } = await run();
    expect(out.slice(2, 6).map((l) => l.split(/\s{2,}/)[0])).toEqual(["alpha", "beta", "zeta", "all"]);
  });

  it("runstats1 AC-2: counts each stop once and a resumed run as done, not no stop", async () => {
    journal("r-20261203-100000", lines(step("task", "implement", 1, "ok"), answer("task", "stop", "blocked"), answer("task", "stop", "blocked")));
    journal("r-20261203-110000", lines(step("task", "implement", 1, "ok"), answer("task", "stop", "norms"), step("task", "implement", 2, "ok"), answer("task", "done")));
    journal("r-20261203-120000", lines(step("task", "implement", 1, "ok"), answer("task", "done")));
    const { out } = await run();
    const task = row(out, "task");
    expect(task).toContain("blocked 2 · norms 1");
    expect(task).toMatch(/2\/3 \(67%\)\s+1\/3 \(33%\)\s+blocked 2/);
  });

  it("runstats1 AC-3: prints green at first attempt for each step, and joins the steps in all", async () => {
    journal("r-20261203-100000", lines(step("task", "implement", 1, "ok"), step("task", "review", 1, "ok"), answer("task", "done")));
    journal("r-20261203-110000", lines(step("task", "implement", 1, "failed"), step("task", "implement", 2, "ok"), answer("task", "done")));
    journal("r-20261203-120000", lines(step("docs", "write", 1, "ok"), step("docs", "implement", 1, "ok"), answer("docs", "done")));
    const { out } = await run();
    const at = out.indexOf("green at first attempt:");
    expect(at).toBeGreaterThan(0);
    expect(out).toContain("  task: implement 1/2 (50%) · review 1/1 (100%)");
    expect(out).toContain("  docs: write 1/1 (100%) · implement 1/1 (100%)");
    expect(out).toContain("  all: implement 2/3 (67%) · review 1/1 (100%) · write 1/1 (100%)");
  });

  it("runstats1 AC-2: no stop counts only the runs that ended done with no stop; an aborted or an open run does not", async () => {
    journal("r-20261203-100000", lines(step("task", "implement", 1, "ok"), answer("task", "done")));
    journal("r-20261203-110000", lines(step("task", "implement", 1, "ok"), answer("task", "aborted")));
    journal("r-20261203-120000", lines(step("task", "implement", 1, "ok")));
    journal("r-20261203-130000", lines(step("task", "implement", 1, "ok"), answer("task", "stop", "blocked"), answer("task", "done")));
    const { out } = await run();
    expect(row(out, "task")).toMatch(/\s2\/4 \(50%\)\s+1\/4 \(25%\)\s+blocked 1/);
    expect(row(out, "all")).toMatch(/\s2\/4 \(50%\)\s+1\/4 \(25%\)\s+blocked 1/);
  });

  it("runstats1 AC-3: green is the outcome of the FIRST line of the step; attempt is the round of the run and is not read", async () => {
    journal("r-20261203-100000", lines(
      step("task", "code", 1, "ok"), step("task", "checks", 1, "failed"),
      step("task", "code", 2, "ok"), step("task", "checks", 2, "ok"), step("task", "review", 2, "ok"), answer("task", "done"),
    ));
    const { out } = await run();
    expect(out).toContain("  task: code 1/1 (100%) · checks 0/1 (0%) · review 1/1 (100%)");
  });

  it("runstats1 AC-3: a step that was red first and ok later is not green (any line ok is the wrong rule)", async () => {
    journal("r-20261203-100000", lines(step("task", "checks", 1, "failed"), step("task", "checks", 2, "ok"), answer("task", "done")));
    journal("r-20261203-110000", lines(step("task", "checks", 2, "ok"), answer("task", "done")));
    const { out } = await run();
    expect(out).toContain("  task: checks 1/2 (50%)");
  });

  it("runstats1 AC-7: --since takes only runs from that day and names it in the first line", async () => {
    journal("r-20261130-100000", lines(step("task", "implement", 1, "ok"), answer("task", "done")));
    journal("r-20261201-100000", lines(step("task", "implement", 1, "ok"), answer("task", "done")));
    const { out } = await run("2026-12-01");
    expect(out[0]).toBe("runs of the runner: 1 since 2026-12-01");
    expect(row(out, "all")).toMatch(/^all\s+1\s/);
  });

  it("runstats1 AC-7: a broken line or a bad folder from before --since is not named", async () => {
    journal("r-20261101-100000", "garbage\n");
    journal("r-20261102-100000", lines(step("task", "implement", 1, "ok"), "not json"));
    journal("r-20261201-100000", lines(step("task", "implement", 1, "ok"), answer("task", "done")));
    const { out } = await run("2026-12-01");
    expect(out).toEqual(expect.not.arrayContaining([expect.stringMatching(/r-202611/)]));
    expect(out.some((l) => l.startsWith("skipped line:") || l.startsWith("left out:"))).toBe(false);
    const all = await run();
    expect(all.out).toContain("skipped line: r-20261102-100000/journal.jsonl:2: not JSON");
    expect(all.out).toContain("left out: r-20261101-100000 — no valid line");
  });

  it("runstats1 AC-8: a date that is not real prints the error, no table, exit 1", async () => {
    journal("r-20261203-100000", lines(step("task", "implement", 1, "ok"), answer("task", "done")));
    for (const bad of ["2026-02-30", "yesterday", "2026-1-1"]) {
      const { code, out } = await run(bad);
      expect(code).toBe(1);
      expect(out).toEqual(["error: --since needs a date like 2026-12-17"]);
    }
  });

  it("runstats1 AC-11: names a broken line, a half-written last line and reads CRLF", async () => {
    const text = [step("task", "implement", 1, "ok"), "not json", JSON.stringify({ type: "step", time: "2026-12-03T10:00:00.000Z" }), JSON.stringify({ type: "other" }), answer("task", "done")].join("\r\n");
    journal("r-20261203-100000", `${text}\r\n{"type":"answer","tim`);
    const { code, out } = await run();
    expect(code).toBe(0);
    expect(out).toContain("skipped line: r-20261203-100000/journal.jsonl:2: not JSON");
    expect(out.some((l) => l.startsWith("skipped line: r-20261203-100000/journal.jsonl:3: field workflow is missing"))).toBe(true);
    expect(out.some((l) => l.startsWith("skipped line: r-20261203-100000/journal.jsonl:4: type is not"))).toBe(true);
    expect(out).toContain("skipped line: r-20261203-100000/journal.jsonl:6: not JSON");
    expect(row(out, "task")).toContain("1/1 (100%)");
  });

  it("runstats1 AC-12: prints one line when the folder is missing or no run is left after --since", async () => {
    const none = await run();
    expect(none).toEqual({ code: 0, out: ["no runs of the runner in .claude/tmp/workflow-runs/"] });
    journal("r-20261101-100000", lines(step("task", "implement", 1, "ok")));
    const late = await run("2026-12-01");
    expect(late).toEqual({ code: 0, out: ["no runs of the runner in .claude/tmp/workflow-runs/ since 2026-12-01"] });
  });

  it("runstats1 AC-13: leaves out a bad name, a missing journal and a journal with no valid line", async () => {
    journal("r-20261203-100000", lines(step("task", "implement", 1, "ok"), answer("task", "done")));
    journal("old-run", lines(step("task", "implement", 1, "ok")));
    journal("r-20261203-110000", "garbage\n");
    mkdirSync(join(dir, ".claude", "tmp", "workflow-runs", "r-20261203-120000"), { recursive: true });
    writeFileSync(join(dir, ".claude", "tmp", "workflow-runs", "notes.txt"), "x");
    const { code, out } = await run();
    expect(code).toBe(0);
    expect(out[0]).toBe("runs of the runner: 1");
    expect(out.some((l) => l.startsWith("left out: old-run — "))).toBe(true);
    expect(out).toContain("left out: r-20261203-110000 — no valid line");
    expect(out).toContain("left out: r-20261203-120000 — no journal.jsonl");
    expect(out.some((l) => l.includes("notes.txt"))).toBe(false);
  });
});
