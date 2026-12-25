/** limit1 AC-2, AC-3, AC-4, AC-5, AC-11, AC-12: a run stops with `cost-limit` at its money limit. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startCommand } from "../../src/commands/start.js";
import { statsCommand } from "../../src/commands/stats.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { Answer, CallInfo, RoleAnswer } from "../../src/runner/types.js";
import { STEPS, log, put, quiet, repo, workflows } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo, valueAfter } from "./role-fixtures.js";
import { cycle } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const info = (costUsd: number | null): CallInfo => ({
  model: "opus", effort: null, turns: 1, calls: 1, costUsd, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings: [],
});
const said = (costUsd: number | null): RoleAnswer => ({ kind: "ok", call: info(costUsd) });

const TWO_ROLES: Json[] = [{ step: "code", role: "implementer" }, { step: "review", role: "code-reviewer" }, { step: "commit" }];
const run = (dir: string): string => join(dir, ".claude/tmp/workflow-runs/t1");

/** A run of fake roles with a journal and a state file; `answers` holds the answer of each step by name. */
async function go(dir: string, answers: Record<string, RoleAnswer>): Promise<{ answer: Answer; called: string[]; lines: Json[]; state: Json }> {
  const called: string[] = [];
  const answer = await runWorkflow(
    { projectDir: dir, workflow: "task", task: { id: "t1", text: "x", verify: "" }, journal: join(run(dir), "journal.jsonl"), stateFile: join(run(dir), "state.json") },
    { ...quiet(), callRole: async (call) => (called.push(call.step), answers[call.step] ?? said(0)) },
  );
  const text = existsSync(join(run(dir), "journal.jsonl")) ? readFileSync(join(run(dir), "journal.jsonl"), "utf8") : "";
  const lines = text.trim() === "" ? [] : text.trim().split("\n").map((l) => JSON.parse(l) as Json);
  return { answer, called, lines, state: JSON.parse(readFileSync(join(run(dir), "state.json"), "utf8")) as Json };
}
const stepLines = (lines: Json[]): Json[] => lines.filter((l) => l["type"] === "step");
const stopOf = (a: Answer): Extract<Answer, { kind: "stop" }> => {
  if (a.kind !== "stop") throw new Error(`not a stop: ${a.kind}`);
  return a;
};

describe("limit1 AC-2: a role call starts only when money is left", () => {
  it("limit1 AC-2: exactly 100 units left starts the call", async () => {
    const dir = repo({ workflows: workflows(TWO_ROLES, { limitUsd: 0.02 }) });
    const r = await go(dir, { code: said(0.01) });
    expect(r.called).toEqual(["code", "review"]);
  });

  it("limit1 AC-2: 99 units left starts no call, writes no step line, and the state stays at the step", async () => {
    const dir = repo({ workflows: workflows(TWO_ROLES, { limitUsd: 0.01 }) });
    const r = await go(dir, { code: said(0.0001) });
    const stop = stopOf(r.answer);
    expect(stop.name).toBe("cost-limit");
    expect(r.called).toEqual(["code"]);
    expect(stepLines(r.lines).map((l) => l["step"])).toEqual(["code"]);
    expect(r.state["step"]).toBe("review");
    expect(r.state["status"]).toBe("stopped");
    expect(stop.reason).toBe('the run spent $0.00 of its limit $0.01 (computed price, not a bill); the step "review" did not start');
  });

  it("limit1 AC-2: a step with commands after the limit still runs", async () => {
    const steps: Json[] = [{ step: "code", role: "implementer" }, { step: "gen", run: ["generate"] }, { step: "review", role: "code-reviewer" }];
    const dir = repo({ workflows: workflows(steps, { limitUsd: 0.01 }) });
    const r = await go(dir, { code: said(0.5) });
    expect(stopOf(r.answer).name).toBe("cost-limit");
    expect(r.called).toEqual(["code"]);
    expect(log(dir)).toEqual(["gen-1", "gen-2"]);
    expect(r.state["step"]).toBe("review");
  });

  it("limit1 AC-2: a run with no limitUsd reads no money file and passes no money", async () => {
    const dir = repo({ workflows: workflows(TWO_ROLES) });
    put(dir, ".agents/accepted/t1.usd.json", "not json");
    const seen: unknown[] = [];
    const answer = await runWorkflow(
      { projectDir: dir, workflow: "task", task: { id: "t1", text: "x", verify: "" } },
      { ...quiet(), callRole: async (call) => (seen.push(call.money), said(9)) },
    );
    // The run may stop at its commit (no file changed), but never for money.
    expect(answer.kind === "stop" ? answer.name : "").not.toBe("cost-limit");
    expect(seen).toEqual([undefined, undefined]);
  });
});

describe("limit1 AC-3: the call gets what is left", () => {
  it("limit1 AC-3: --max-budget-usd is the remainder with at most 4 decimals", async () => {
    const dir = roleRepo({ workflows: workflows(STEPS, { limitUsd: 5 }) });
    const r = await cycle(dir, [doneWith({}), reviewWith()].map((x, i) => (i === 0 ? { ...x, costUsd: 1.23456 } : x)));
    expect(r.log.length).toBe(2);
    expect(valueAfter(r.log[0]!.argv, "--max-budget-usd")).toBe("5");
    expect(valueAfter(r.log[1]!.argv, "--max-budget-usd")).toBe("3.7654");
  });

  it("limit1 AC-3: with no limitUsd the argv has no --max-budget-usd", async () => {
    const dir = roleRepo();
    const r = await cycle(dir, [doneWith(), reviewWith()]);
    expect(r.log.length).toBe(2);
    for (const l of r.log) expect(l.argv).not.toContain("--max-budget-usd");
  });
});

const BUDGET = (cost: number): Json => ({ type: "result", subtype: "error_max_budget_usd", is_error: false, num_turns: 2, total_cost_usd: cost });

describe("limit1 AC-4: a call ended at the limit is not made again", () => {
  it("limit1 AC-4: the subtype error_max_budget_usd gives one call, a step line with the cost, the edits kept, and the stop", async () => {
    const dir = roleRepo({ workflows: workflows(STEPS, { limitUsd: 5 }) });
    const r = await cycle(dir, [{ writes: { "work.txt": "good\n" }, stdout: BUDGET(5.2) }, doneWith()]);
    expect(r.log.length).toBe(1);
    const lines = r.journal.filter((l) => l["type"] === "step");
    expect(lines.length).toBe(1);
    expect(lines[0]).toMatchObject({ step: "code", outcome: "cost-limit", cost: 5.2, calls: 1 });
    expect(readFileSync(join(dir, "work.txt"), "utf8")).toBe("good\n");
    const stop = stopOf(r.answer);
    expect(stop.name).toBe("cost-limit");
    expect(stop.reason).toBe('the run spent $5.20 of its limit $5.00 (computed price, not a bill); Claude Code ended the call of the step "code" at the limit');
  });

  it("limit1 AC-4: a first call that leaves less than 100 units gives no second call", async () => {
    const dir = roleRepo({ workflows: workflows(STEPS, { limitUsd: 0.01 }) });
    const r = await cycle(dir, [{ output: { nonsense: true }, costUsd: 0.0095 }, doneWith()]);
    expect(r.log.length).toBe(1);
    const stop = stopOf(r.answer);
    expect(stop.name).toBe("cost-limit");
    expect(stop.reason).toContain('the second call of the step "code" did not start');
    expect(r.journal.filter((l) => l["type"] === "step")[0]).toMatchObject({ outcome: "cost-limit", cost: 0.0095, calls: 1 });
  });

  it("limit1 AC-4: a first call that leaves enough gets a second call with what is left", async () => {
    const dir = roleRepo({ workflows: workflows(STEPS, { limitUsd: 1 }) });
    const r = await cycle(dir, [{ output: { nonsense: true }, costUsd: 0.25 }, doneWith()]);
    expect(r.log.length).toBeGreaterThanOrEqual(2);
    expect(valueAfter(r.log[1]!.argv, "--max-budget-usd")).toBe("0.75");
  });

  it("limit1 AC-4: a role that also broke the rules of writes gives that stop instead", async () => {
    const dir = roleRepo({ workflows: workflows(STEPS, { limitUsd: 5 }) });
    const r = await cycle(dir, [doneWith(), { writes: { "extra.txt": "x\n" }, stdout: BUDGET(0.1) }]);
    const stop = stopOf(r.answer);
    expect(stop.name).not.toBe("cost-limit");
    expect(r.journal.filter((l) => l["type"] === "step").at(-1)?.["outcome"]).not.toBe("cost-limit");
  });
});

describe("limit1 AC-5: the output of the stop", () => {
  it("limit1 AC-5: four lines, three keys in the answer line, exit 3, and stats counts the stop", async () => {
    const dir = roleRepo({ workflows: workflows(STEPS, { limitUsd: 5 }) });
    const f = fake([{ ...doneWith(), costUsd: 5.123 }, reviewWith()]);
    const lines: string[] = [];
    const code = await startCommand("task", "Write the work file", { verify: "grep -q good work.txt" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    expect(code).toBe(3);
    const at = lines.indexOf("stop: cost-limit");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(lines[at + 1]).toBe('reason: the run spent $5.12 of its limit $5.00 (computed price, not a bill); the step "review" did not start');
    expect(lines[at + 2]).toMatch(/^next: agent-stack resume r-\d{8}-\d{6} --more-usd <n>$/);
    expect(lines[at + 3]).toMatch(/^journal: /);
    expect(lines.filter((l) => l.startsWith("next:")).length).toBe(1);
    const journal = /journal: (\S+)/.exec(lines.join("\n"))?.[1] ?? "";
    const last = JSON.parse(readFileSync(join(dir, journal), "utf8").trim().split("\n").at(-1) ?? "") as Json;
    expect(last).toMatchObject({ type: "answer", name: "cost-limit", spentUsd: 5.123, limitUsd: 5, unknownCostSteps: 0 });
    const out: string[] = [];
    await statsCommand({}, { projectDir: dir, out: (l) => out.push(l) });
    expect(out.join("\n")).toMatch(/cost-limit\W+1/);
  });
});

describe("limit1 AC-11: a broken added money file stops the run", () => {
  const file = ".agents/accepted/t1.usd.json";

  it.each([
    ["not JSON", "{oops"],
    ["not the shape", JSON.stringify({ version: 2, run: "t1", added: [] })],
    ["another run", JSON.stringify({ version: 1, run: "t2", added: [{ usd: 1, time: "2026-12-22T10:00:00Z" }] })],
    ["a usd of 0", JSON.stringify({ version: 1, run: "t1", added: [{ usd: 0, time: "2026-12-22T10:00:00Z" }] })],
    ["a usd that is text", JSON.stringify({ version: 1, run: "t1", added: [{ usd: "3", time: "2026-12-22T10:00:00Z" }] })],
  ])("limit1 AC-11: a file with %s stops the run with cost-limit, names the file, and starts no call", async (_name, text) => {
    const dir = roleRepo({ workflows: workflows(STEPS, { limitUsd: 5 }) });
    mkdirSync(join(dir, ".agents/accepted"), { recursive: true });
    writeFileSync(join(dir, file), text);
    const r = await cycle(dir, [doneWith(), reviewWith()]);
    const stop = stopOf(r.answer);
    expect(stop.name).toBe("cost-limit");
    expect(stop.reason).toContain(file);
    expect(stop.reason).toContain("repair or remove it");
    expect(r.log.length).toBe(0);
  });

  it("limit1 AC-11: a good file adds its money to the limit", async () => {
    const dir = repo({ workflows: workflows(TWO_ROLES, { limitUsd: 0.01 }) });
    put(dir, file, JSON.stringify({ version: 1, run: "t1", added: [{ usd: 3, time: "2026-12-22T10:00:00Z" }] }));
    const r = await go(dir, { code: said(0.5) });
    expect(r.called).toEqual(["code", "review"]);
  });
});

describe("limit1 AC-12: an unknown cost is never counted as 0", () => {
  const THREE: Json[] = [{ step: "a", role: "implementer" }, { step: "b", role: "implementer" }, { step: "c", role: "code-reviewer" }, { step: "commit" }];

  it("limit1 AC-12: an unknown-cost step counts as the highest known cost, and the reason says at least", async () => {
    const dir = repo({ workflows: workflows(THREE, { limitUsd: 2.8 }) });
    const r = await go(dir, { a: said(1.4), b: said(null) });
    const stop = stopOf(r.answer);
    expect(r.called).toEqual(["a", "b"]);
    expect(stop.reason).toBe('the run spent at least $2.80 (1 step of unknown cost counted as $1.40 each) of its limit $2.80 (computed price, not a bill); the step "c" did not start');
    expect(stop).toMatchObject({ spentUsd: 2.8, limitUsd: 2.8, unknownCostSteps: 1 });
  });

  it("limit1 AC-12: with no known cost it counts as limitUsd without the added money", async () => {
    const dir = repo({ workflows: workflows(THREE, { limitUsd: 5 }) });
    put(dir, ".agents/accepted/t1.usd.json", JSON.stringify({ version: 1, run: "t1", added: [{ usd: 3, time: "2026-12-22T10:00:00Z" }] }));
    const r = await go(dir, { a: said(null), b: said(null), c: said(null) });
    // 8 of limit; the first unknown counts 5, the second also 5: the run stops before the third step.
    const stop = stopOf(r.answer);
    expect(r.called).toEqual(["a", "b"]);
    expect(stop.reason).toBe('the run spent at least $10.00 (2 steps of unknown cost counted as $5.00 each) of its limit $8.00 (computed price, not a bill); the step "c" did not start');
  });
});
