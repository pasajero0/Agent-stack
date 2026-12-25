/** limit1 AC-7, AC-9, AC-13: the four token columns of `stats --csv`, and the warning of a missing limitUsd. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";
import { switchboardCommand } from "../../src/commands/switchboard.js";
import { readRuns } from "../../src/journal/stats-read.js";
import { board, cleanProjects, project, type Json } from "../runner/fixtures.js";
import { cycle as runCycle, doneWith, reviewWith, roleRepo } from "../runner/role-fixtures.js";

let dir: string;
let outDir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "limit1-output-"));
  outDir = mkdtempSync(join(tmpdir(), "limit1-output-out-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outDir, { recursive: true, force: true });
  cleanProjects();
});

const RUNS = join(".claude", "tmp", "workflow-runs");
const TOKENS = { input: 10, output: 20, cacheRead: 30, cacheWrite: 40 };

const step = (seconds: number, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ type: "step", time: "2026-12-03T10:00:00.000Z", workflow: "task", step: "code", attempt: 1, seconds, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null, ...extra });
const role = (seconds: number, extra: Record<string, unknown> = {}): string => step(seconds, { role: "implementer", cost: 1, calls: 1, ...extra });

function journal(id: string, ...l: string[]): void {
  const d = join(dir, RUNS, id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), `${l.join("\n")}\n`);
}

async function csvRows(): Promise<string[]> {
  const file = join(outDir, "s.csv");
  const code = await statsCommand({ csv: file }, { projectDir: dir, out: () => undefined });
  expect(code).toBe(0);
  return readFileSync(file, "utf8").trimEnd().split("\n");
}

describe("limit1 stats csv tokens", () => {
  it("limit1 AC-7: the header has the four token columns after the nine old ones", async () => {
    journal("r-20261203-090000", step(1));
    const rows = await csvRows();
    expect(rows[0]).toBe("run,workflow,end,stops,work_seconds,wait_seconds,cost_usd,unknown_cost_steps,commits,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,work_minutes,code_passes");
  });

  it("limit1 AC-7: the four cells are the sums of the tokens of the role steps", async () => {
    journal("r-20261203-090000", role(1, { tokens: TOKENS }), role(2, { tokens: TOKENS }), step(3));
    const rows = await csvRows();
    expect(rows[1]!.split(",").slice(9, 13)).toEqual(["20", "40", "60", "80"]);
  });

  it("limit1 AC-7: a run with no role step has 0 in all four", async () => {
    journal("r-20261203-090000", step(1), step(2));
    const rows = await csvRows();
    expect(rows[1]!.split(",").slice(9, 13)).toEqual(["0", "0", "0", "0"]);
  });

  it("limit1 AC-7: a role step with null tokens gives unknown in all four", async () => {
    journal("r-20261203-090000", role(1, { tokens: TOKENS }), role(2, { tokens: null }));
    const rows = await csvRows();
    expect(rows[1]!.split(",").slice(9, 13)).toEqual(["unknown", "unknown", "unknown", "unknown"]);
  });

  it("limit1 AC-7: the screen of stats has no token column", async () => {
    journal("r-20261203-090000", role(1, { tokens: TOKENS }));
    const out: string[] = [];
    await statsCommand({}, { projectDir: dir, out: (l) => out.push(l) });
    expect(out.join("\n")).not.toContain("input_tokens");
  });
});

describe("limit1 stats read tokens", () => {
  const BAD: Array<[string, Record<string, unknown>]> = [
    ["a negative number", { tokens: { ...TOKENS, input: -1 } }],
    ["a text", { tokens: "many" }],
    ["three keys", { tokens: { input: 1, output: 2, cacheRead: 3 } }],
    ["a fraction", { tokens: { ...TOKENS, output: 1.5 } }],
    ["no tokens key", {}],
  ];

  it.each(BAD)("limit1 AC-13: %s is read, the cost counts, no skipped line, the tokens are unknown", async (_name, extra) => {
    journal("r-20261203-090000", role(7, { cost: 2.5, ...extra }));
    const read = readRuns(dir, undefined);
    expect(read.skipped).toEqual([]);
    expect(read.runs).toHaveLength(1);
    const line = read.runs[0]!.lines[0]!;
    expect(line.type === "step" && line.tokens).toBe(null);
    expect(line.type === "step" && line.seconds).toBe(7);
    const rows = await csvRows();
    expect(rows[1]!.split(",").slice(4, 7)).toEqual(["7", "0", "2.50"]);
    expect(rows[1]!.split(",").slice(9, 13)).toEqual(["unknown", "unknown", "unknown", "unknown"]);
  });

  it("limit1 AC-13: valid tokens are kept with the line", () => {
    journal("r-20261203-090000", role(1, { tokens: TOKENS }));
    const line = readRuns(dir, undefined).runs[0]!.lines[0]!;
    expect(line.type === "step" && line.tokens).toEqual(TOKENS);
  });
});

const LINE = (file: string, names: string): string =>
  `warning: ${file}: no limitUsd in ${names}: the runner sets no money limit for them; add "limitUsd": <dollars>`;

const ALL = ["task", "plan", "story-end"];

/** A board with the workflows `task`, `plan`, `story-end`; `limited` names those that have a limitUsd. */
function boardWith(limited: string[], story: Json | null = null): string {
  const base: Json = {
    task: { attempts: 2, steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"], onRed: "code" }, { step: "commit" }] },
    plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] },
    "story-end": { steps: [{ step: "review", role: "code-reviewer" }, { step: "checks", run: ["test"] }] },
  };
  const w: Json = {};
  for (const n of ALL) w[n] = { ...base[n], ...(limited.includes(n) ? { limitUsd: 5 } : {}) };
  const d = project({ workflows: w, index: story === null ? undefined : { workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" } });
  if (story !== null) writeFileSync(join(d, ".agents/switchboard/story.json"), JSON.stringify(story));
  return d;
}

const STORY: Json = { after: ["plan"], atEnd: ["test"], end: "story-end", fix: "task", fixes: 1 };

describe("limit1 switchboard warning", () => {
  it("limit1 AC-9: one line names the workflows with no limitUsd, in the order of the file", async () => {
    const r = await board(boardWith(["plan"]));
    expect(r.code).toBe(0);
    expect(r.lines.filter((l) => l.includes("no limitUsd"))).toEqual([LINE("workflows.json", "task, story-end")]);
  });

  it("limit1 AC-9: a story with no limitUsd gives its own line", async () => {
    const r = await board(boardWith(ALL, STORY));
    expect(r.code).toBe(0);
    expect(r.lines.filter((l) => l.includes("no limitUsd"))).toEqual([LINE("story.json", "story")]);
  });

  it("limit1 AC-9: a board where all have a limit prints no such line", async () => {
    const r = await board(boardWith(ALL, { ...STORY, limitUsd: 20 }));
    expect(r.code).toBe(0);
    expect(r.text).not.toContain("no limitUsd");
  });

  it("limit1 AC-9: the diagram has no such line", async () => {
    const r = await board(boardWith([]), true);
    expect(r.code).toBe(0);
    expect(r.text).not.toContain("no limitUsd");
  });

  it("limit1 AC-9: the command is the one that prints it", async () => {
    const lines: string[] = [];
    await switchboardCommand({}, { projectDir: boardWith([]), out: (l) => lines.push(l) });
    expect(lines.filter((l) => l.includes("no limitUsd"))).toEqual([LINE("workflows.json", "task, plan, story-end")]);
  });

  it("limit1 AC-9: a run of a workflow with no limitUsd passes no --max-budget-usd", async () => {
    const dir2 = roleRepo();
    const r = await runCycle(dir2, [doneWith(), reviewWith()]);
    expect(r.log.length).toBe(2);
    for (const l of r.log) expect(l.argv).not.toContain("--max-budget-usd");
  });
});
