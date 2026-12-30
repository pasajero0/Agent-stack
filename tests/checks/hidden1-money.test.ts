/** hidden1 AC-12, AC-1: the money and the call of acceptance-writer in the step `hidden` are counted by the readers of the journal. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { headSha } from "../../src/adapters/git/git.js";
import { totalText, type Counted } from "../../src/journal/journal.js";
import { readSpend } from "../../src/journal/spend.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { CallInfo, RoleAnswer, RoleRequest } from "../../src/runner/types.js";
import { cleanProjects } from "../runner/fixtures.js";
import { cleanFakes, deps, fake } from "../runner/role-fixtures.js";
import { PLAN, SPEC, cleanHomes, exits, hiddenProject, type HiddenProject } from "./hidden-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
  cleanHomes();
});

const info = (costUsd: number): CallInfo => ({ model: "opus", effort: null, turns: 1, calls: 1, costUsd, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings: [] });

/** An end run with a fake writer that makes the files and answers `answer`; returns the step lines of its journal. */
async function endRun(p: HiddenProject, id: string, answer: RoleAnswer): Promise<Record<string, unknown>[]> {
  const journal = join(p.dir, ".agents", "journal", `${id}.jsonl`);
  const f = fake([]);
  const callRoleIn = (projectDir: string) => async (_request: RoleRequest): Promise<RoleAnswer> => {
    const file = join(projectDir, "tests/hidden", "h1-AC-1.sh");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, exits(1));
    return answer;
  };
  await runWorkflow(
    { projectDir: p.dir, workflow: "story-end", task: { id, text: "end", verify: "" }, reviewBase: headSha(p.dir), story: { plan: PLAN, spec: SPEC }, journal },
    { ...deps(p.dir, f.env), hiddenHome: p.home, callRoleIn },
  );
  return readFileSync(journal, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as Record<string, unknown>)
    .filter((l) => l["type"] === "step");
}

const journalOf = (id: string, p: HiddenProject): string => join(p.dir, ".agents", "journal", `${id}.jsonl`);

describe("hidden1 AC-12: the call of the writer is in the journal line", () => {
  it("hidden1 AC-12: the line of the step hidden has role acceptance-writer, calls 1 and the cost; totalText and readSpend count them", async () => {
    const p = hiddenProject();
    const lines = await endRun(p, "r-20261230-120000", { kind: "ok", report: "done", call: info(0.01) });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ step: "hidden", role: "acceptance-writer", agent: "claude-code", calls: 1, cost: 0.01 });
    const text = totalText(lines as unknown as Counted[]);
    expect(text).toContain("1 role call,");
    expect(text).toContain("cost $0.01");
    const spend = readSpend(journalOf("r-20261230-120000", p));
    expect(spend.costs).toHaveLength(1);
    expect(spend.unknown).toBe(0);
  });

  it("hidden1 AC-12: a call that ended with cost-limit is counted too", async () => {
    const p = hiddenProject();
    const lines = await endRun(p, "r-20261230-120100", { kind: "cost-limit", reason: "the limit", call: info(0.02) });
    expect(lines[0]).toMatchObject({ role: "acceptance-writer", outcome: "cost-limit", calls: 1, cost: 0.02 });
    expect(totalText(lines as unknown as Counted[])).toContain("1 role call,");
    expect(readSpend(journalOf("r-20261230-120100", p)).costs).toHaveLength(1);
  });
});

describe("hidden1 AC-1: a run on a stored store makes no call", () => {
  it("hidden1 AC-1: the second end run has role null and costs nothing", async () => {
    const p = hiddenProject();
    await endRun(p, "r-20261230-120200", { kind: "ok", report: "done", call: info(0.01) });
    const second = await endRun(p, "r-20261230-120300", { kind: "ok", report: "done", call: info(0.01) });
    expect(second[0]).toMatchObject({ step: "hidden", role: null, agent: null, calls: null, cost: null });
    expect(totalText(second as unknown as Counted[])).toContain("0 role calls");
    expect(readSpend(journalOf("r-20261230-120300", p)).costs).toEqual([]);
  });
});
