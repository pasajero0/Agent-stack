import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";

let dir: string;
let outDir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "runstats1-csv-"));
  outDir = mkdtempSync(join(tmpdir(), "runstats1-csv-out-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outDir, { recursive: true, force: true });
});

const RUNS = join(".claude", "tmp", "workflow-runs");

const step = (workflow: string, seconds: number, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ type: "step", time: "2026-12-03T10:00:00.000Z", workflow, step: "implement", attempt: 1, seconds, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null, ...extra });
const answer = (workflow: string, kind: string, name?: string): string =>
  JSON.stringify({ type: "answer", time: "2026-12-03T10:05:00.000Z", workflow, kind, ...(name === undefined ? {} : { name }) });
const lines = (...l: string[]): string => `${l.join("\n")}\n`;

function journal(id: string, text: string): void {
  const d = join(dir, RUNS, id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), text);
}

function seed(): void {
  journal("r-20261203-101500", lines(step("task", 512, { role: "implementer", commit: "abc" }), answer("task", "done")));
  journal("r-20261203-090000", lines(
    step("docs", 10, { role: "writer", model: "m", cost: 1.234, calls: 2, commit: "c1" }),
    step("docs", 20, { role: "writer", model: "m", cost: 0.5, calls: 1, commit: "c1" }),
    answer("docs", "stop", "blocked"), answer("docs", "stop", "norms"), answer("docs", "done"),
  ));
  journal("r-20261204-090000", lines(step("task", 3), answer("task", "aborted")));
  journal("r-20261205-090000", lines(step("task", 3)));
}

async function run(opts: { since?: string; csv?: string } = {}): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await statsCommand(opts, { projectDir: dir, out: (l) => out.push(l) });
  return { code, out };
}

/** Every file under the runs folder with its bytes and modification time. */
function snapshot(): string[] {
  const res: string[] = [];
  const walk = (p: string): void => {
    for (const e of readdirSync(p, { withFileTypes: true })) {
      const f = join(p, e.name);
      if (e.isDirectory()) walk(f);
      else res.push(`${f}|${readFileSync(f, "utf8")}|${statSync(f).mtimeMs}`);
    }
  };
  walk(join(dir, RUNS));
  return res.sort();
}

describe("runstats1 csv", () => {
  it("runstats1 AC-9: prints the table, writes the CSV oldest first, replaces an older file, prints the csv line", async () => {
    seed();
    const file = join(outDir, "stats.csv");
    writeFileSync(file, "old\n");
    const { code, out } = await run({ csv: file });
    expect(code).toBe(0);
    expect(out[0]).toBe("runs of the runner: 4");
    expect(out[out.length - 1]).toBe(`csv: ${file} (4 runs)`);
    expect(readFileSync(file, "utf8")).toBe(
      [
        "run,workflow,end,stops,work_seconds,wait_seconds,cost_usd,unknown_cost_steps,commits,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,work_minutes,code_passes",
        "r-20261203-090000,docs,done,2,30,0,1.73,0,1,unknown,unknown,unknown,unknown,0.5,2",
        "r-20261203-101500,task,done,0,512,0,unknown,1,1,unknown,unknown,unknown,unknown,8.5,1",
        "r-20261204-090000,task,aborted,0,3,0,0.00,0,0,0,0,0,0,0.1,1",
        "r-20261205-090000,task,open,0,3,0,0.00,0,0,0,0,0,0,0.1,1",
        "",
      ].join("\n"),
    );
  });

  it("runstats1 AC-9: wait_seconds of a run with a stop is the seconds to the start of the next line", async () => {
    const at = (hms: string): string => `2026-12-03T${hms}.000Z`;
    journal("r-20261203-100000", lines(
      JSON.stringify({ type: "step", time: at("10:00:10"), workflow: "task", step: "implement", attempt: 1, seconds: 10, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null }),
      JSON.stringify({ type: "answer", time: at("10:01:00"), workflow: "task", kind: "stop", name: "blocked" }),
      JSON.stringify({ type: "step", time: at("10:03:00"), workflow: "task", step: "implement", attempt: 2, seconds: 30, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null }),
      JSON.stringify({ type: "answer", time: at("10:03:01"), workflow: "task", kind: "done" }),
    ));
    const file = join(outDir, "w.csv");
    await run({ csv: file });
    // The next step line starts at 10:02:30; the stop was at 10:01:00.
    expect(readFileSync(file, "utf8").split("\n")[1]).toBe("r-20261203-100000,task,done,1,40,90,0.00,0,0,0,0,0,0,0.7,2");
  });

  it("runstats1 AC-6: writes unknown in cost_usd of a run with an unknown cost step", async () => {
    journal("r-20261203-101500", lines(step("task", 512, { role: "implementer", commit: "abc" }), answer("task", "done")));
    const file = join(outDir, "u.csv");
    await run({ csv: file });
    expect(readFileSync(file, "utf8").split("\n")[1]).toBe("r-20261203-101500,task,done,0,512,0,unknown,1,1,unknown,unknown,unknown,unknown,8.5,1");
  });

  it("runstats1 AC-10: a folder that does not exist gives exit 1, the error line, the table and no file", async () => {
    seed();
    const before = snapshot();
    const file = join(outDir, "no-such", "stats.csv");
    const { code, out } = await run({ csv: file });
    expect(code).toBe(1);
    expect(out[0]).toBe("runs of the runner: 4");
    expect(out.some((l) => l.startsWith("error: csv not written: "))).toBe(true);
    expect(out.some((l) => l.startsWith("csv: "))).toBe(false);
    expect(existsSync(join(outDir, "no-such"))).toBe(false);
    expect(snapshot()).toEqual(before);
  });

  it("runstats1 AC-10: a path inside .claude/tmp/workflow-runs/ gives exit 1, the error line and no new file", async () => {
    seed();
    const before = snapshot();
    const inside = join(dir, RUNS, "r-20261203-101500", "stats.csv");
    const { code, out } = await run({ csv: inside });
    expect(code).toBe(1);
    expect(out[0]).toBe("runs of the runner: 4");
    expect(out.some((l) => l.startsWith("error: csv not written: "))).toBe(true);
    expect(existsSync(inside)).toBe(false);
    const direct = await run({ csv: join(dir, RUNS, "stats.csv") });
    expect(direct.code).toBe(1);
    expect(snapshot()).toEqual(before);
  });

  it("runstats1 AC-10: a folder next to the runs folder with the same name start is allowed", async () => {
    seed();
    const sibling = join(dir, ".claude", "tmp", "workflow-runs-copy");
    mkdirSync(sibling, { recursive: true });
    const { code } = await run({ csv: join(sibling, "s.csv") });
    expect(code).toBe(0);
  });

  it("runstats1 AC-8: a bad --since writes no CSV; AC-12: no counted run writes no CSV", async () => {
    seed();
    const file = join(outDir, "x.csv");
    expect((await run({ since: "2026-02-30", csv: file })).code).toBe(1);
    expect(existsSync(file)).toBe(false);
    expect((await run({ since: "2027-01-01", csv: file })).code).toBe(0);
    expect(existsSync(file)).toBe(false);
  });

  it("runstats1 AC-14: the files under .claude/tmp/workflow-runs/ stay the same in every way of running", async () => {
    seed();
    journal("r-20261206-090000", `${step("task", 1)}\nnot json\n{"type":"answer","tim`);
    const before = snapshot();
    await run();
    expect(snapshot()).toEqual(before);
    await run({ since: "bad" });
    expect(snapshot()).toEqual(before);
    await run({ csv: join(outDir, "good.csv") });
    expect(snapshot()).toEqual(before);
    await run({ csv: join(dir, RUNS, "refused.csv") });
    expect(snapshot()).toEqual(before);
    await run({ csv: join(outDir, "missing", "x.csv") });
    expect(snapshot()).toEqual(before);
  });
});
