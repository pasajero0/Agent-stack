import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "budget1-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const step = (workflow: string): string =>
  JSON.stringify({ type: "step", time: "2026-12-03T10:00:00.000Z", workflow, step: "implement", attempt: 1, seconds: 5, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null });
const answer = (workflow: string, kind: string, name?: string, stopKind?: string): string =>
  JSON.stringify({ type: "answer", time: "2026-12-03T10:05:00.000Z", workflow, kind, ...(name === undefined ? {} : { name }), ...(stopKind === undefined ? {} : { stopKind }) });
const lines = (...l: string[]): string => `${l.join("\n")}\n`;

function journal(id: string, text: string): void {
  const d = join(dir, ".claude", "tmp", "workflow-runs", id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), text);
}
function gates(text: string): void {
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, ".claude", "gates.json"), text);
}
/** A finished task run with the given stops (names of stops, each followed by done). */
function taskRun(id: string, ...stops: string[]): void {
  journal(id, lines(step("task"), ...stops.map((n) => answer("task", "stop", n)), answer("task", "done")));
}
/** Run ids of the day 2026-12-03, in order of n. */
const idOf = (n: number): string => `r-20261203-${String(100000 + n).slice(1).padStart(6, "0")}`;

async function run(csv?: string): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await statsCommand(csv === undefined ? {} : { csv }, { projectDir: dir, out: (l) => out.push(l) });
  return { code, out };
}
const budgetLine = (out: string[]): string => out.find((l) => l.startsWith("error budget:")) ?? "";

describe("budget1 error budget", () => {
  it("budget1 AC-5: an error run counts once however many error stops; a question stop does not count; within and spent", async () => {
    taskRun(idOf(1), "blocked", "attempts-used");
    taskRun(idOf(2), "old-test");
    taskRun(idOf(3));
    const first = await run();
    expect(budgetLine(first.out)).toBe("error budget: 1 errors in the last 3 task runs, target at most 4: within");
    gates(JSON.stringify({ run: { errorBudget: 0 } }));
    const second = await run();
    expect(budgetLine(second.out)).toBe("error budget: 1 errors in the last 3 task runs, target at most 0: spent");
    expect(second.code).toBe(0);
  });

  it("budget1 AC-7: the target comes from run.errorBudget; no file, a list or no key give 4 with no warning; a bad other key changes nothing", async () => {
    taskRun(idOf(1), "blocked");
    gates(JSON.stringify({ run: { errorBudget: 0 } }));
    expect(budgetLine((await run()).out)).toContain("target at most 0: spent");
    rmSync(join(dir, ".claude", "gates.json"));
    const none = await run();
    expect(budgetLine(none.out)).toContain("target at most 4: within");
    gates("[]");
    const list = await run();
    expect(budgetLine(list.out)).toContain("target at most 4: within");
    gates(JSON.stringify({ run: {} }));
    const nokey = await run();
    expect(budgetLine(nokey.out)).toContain("target at most 4: within");
    gates(JSON.stringify({ run: { maxTurns: -1 } }));
    const other = await run();
    expect(budgetLine(other.out)).toContain("target at most 4: within");
    for (const r of [none, list, nokey, other]) {
      expect(r.code).toBe(0);
      expect(r.out.some((l) => l.startsWith("warning:"))).toBe(false);
    }
  });

  it("budget1 AC-9: with only runs of other workflows, prints task runs: none and error budget: no task run", async () => {
    journal(idOf(1), lines(step("docs"), answer("docs", "stop", "blocked"), answer("docs", "done")));
    const { code, out } = await run();
    expect(code).toBe(0);
    expect(out).toContain("task runs: none");
    expect(budgetLine(out)).toBe("error budget: no task run");
  });

  it("budget1 AC-10: a bad run.errorBudget prints the warning, uses 4 and exits 0", async () => {
    taskRun(idOf(1), "blocked");
    for (const [raw, shown] of [["-1", "-1"], ["2.5", "2.5"], ['"4"', '"4"'], ["null", "null"]] as const) {
      gates(`{"run":{"errorBudget":${raw}}}`);
      const { code, out } = await run();
      expect(code).toBe(0);
      const at = out.indexOf(`warning: gates.json run.errorBudget must be a whole number of 0 or more; got ${shown}; the target is 4`);
      expect(at).toBeGreaterThan(-1);
      expect(out[at + 1]).toBe("error budget: 1 errors in the last 1 task runs, target at most 4: within");
      expect(out[at - 1]?.startsWith("task runs:")).toBe(true);
    }
  });

  it("budget1 AC-13: the window is the 20 newest task runs; with fewer, all of them", async () => {
    taskRun(idOf(1), "blocked");
    taskRun(idOf(2), "blocked");
    for (let n = 3; n <= 22; n++) taskRun(idOf(n));
    expect(budgetLine((await run()).out)).toBe("error budget: 0 errors in the last 20 task runs, target at most 4: within");
    rmSync(join(dir, ".claude", "tmp"), { recursive: true, force: true });
    for (let n = 1; n <= 3; n++) taskRun(idOf(n));
    expect(budgetLine((await run()).out)).toBe("error budget: 0 errors in the last 3 task runs, target at most 4: within");
  });

  it("budget1 AC-15: journals with no stopKind: the old lines and the first 13 columns of the CSV are as before", async () => {
    journal(idOf(1), lines(step("task"), answer("task", "stop", "blocked"), answer("task", "done")));
    journal(idOf(2), lines(step("task"), answer("task", "done")));
    const csv = join(dir, "out.csv");
    const { code, out } = await run(csv);
    expect(code).toBe(0);
    const isNew = (l: string): boolean => l === "stops by kind:" || /^ {2}.*: errors /.test(l) || l.startsWith("task runs:") || l.startsWith("error budget:") || l.startsWith("csv:");
    expect(out.filter((l) => !isNew(l))).toEqual(EXPECTED_OLD_LINES);
    const cols = readFileSync(csv, "utf8").trimEnd().split("\n").map((l) => l.split(",").slice(0, 13).join(","));
    expect(cols).toEqual(EXPECTED_CSV);
  });
});

const EXPECTED_OLD_LINES: string[] = [
  "runs of the runner: 2",
  "workflow  runs  done        no stop    stops      work  wait  cost/run  cost/commit",
  "task      2     2/2 (100%)  1/2 (50%)  blocked 1  10s   0s    $0.00     —",
  "all       2     2/2 (100%)  1/2 (50%)  blocked 1  10s   0s    $0.00     —",
  "green at first attempt:",
  "  task: implement 2/2 (100%)",
  "  all: implement 2/2 (100%)",
  "cost by role:",
  "  task: —",
  "  all: —",
  "cost by model:",
  "  task: —",
  "  all: —",
];
const EXPECTED_CSV: string[] = [
  "run,workflow,end,stops,work_seconds,wait_seconds,cost_usd,unknown_cost_steps,commits,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens",
  "r-20261203-000001,task,done,1,5,0,0.00,0,0,0,0,0,0",
  "r-20261203-000002,task,done,0,5,0,0.00,0,0,0,0,0,0",
];
