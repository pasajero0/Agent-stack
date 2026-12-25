/** limit1 AC-6, AC-10: `resume --more-usd <n>` adds money to a run that stopped with `cost-limit`, and its refusals. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readAddedMoney } from "../../src/guards/added-money.js";
import type { CallInfo, RoleAnswer } from "../../src/runner/types.js";
import { put, repo, workflows, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { launch, folderBytes, RID, resume, stateOf } from "./resume-fixtures.js";

afterEach(cleanProjects);

const info = (costUsd: number): CallInfo => ({
  model: "opus", effort: null, turns: 1, calls: 1, costUsd, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings: [],
});
const said = (costUsd: number): RoleAnswer => ({ kind: "ok", call: info(costUsd) });
const review = (costUsd: number): Play => () => said(costUsd);

const STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "review", role: "code-reviewer" }, { step: "review2", role: "code-reviewer" }, { step: "commit" }];
const FILE = `.agents/accepted/${RID}.usd.json`;

/** A run whose first role call costs $0.50 against a limit of $0.01: it stopped with `cost-limit` before the step "review". */
async function stopped(): Promise<string> {
  const dir = repo({ workflows: workflows(STEPS, { limitUsd: 0.01 }) });
  const code: Play = () => {
    put(dir, "work.txt", "good\n");
    return { ...said(0.5), commit: { type: "feat", subject: "add the work" } };
  };
  const first = await launch(dir, { implementer: [code] });
  expect(first.answer).toMatchObject({ kind: "stop", name: "cost-limit" });
  return dir;
}

const entries = (dir: string): { usd: number; time: string }[] => (JSON.parse(readFileSync(join(dir, FILE), "utf8")) as { added: { usd: number; time: string }[] }).added;

describe("limit1 AC-6: --more-usd adds money and the run goes on", () => {
  it("limit1 AC-6: the money is written before the go-on, the run goes on at the step that stopped, and ends done", async () => {
    const dir = await stopped();
    const before = stateOf(dir);
    const r = await resume(dir, { "code-reviewer": [review(0.01)] }, { moreUsd: "0.50" });
    expect(r.code).toBe(3);
    // The call of the step that stopped saw the added money: 0.50 + 0.01 limit - 0.50 spent = 100 units.
    expect(r.calls.map((c) => c.step)).toEqual(["review"]);
    expect(r.calls[0]?.money?.leftUnits).toBe(100);
    expect(entries(dir).map((e) => e.usd)).toEqual([0.5]);
    expect(new Date(entries(dir)[0]?.time ?? "").toISOString()).toBe(entries(dir)[0]?.time);
    expect(stateOf(dir)["attempt"]).toBe(before["attempt"]);
    expect(stateOf(dir)["attemptCap"]).toBe(before["attemptCap"]);
  });

  it("limit1 AC-6: two resumes give two entries and the sum of both, and the run ends done", async () => {
    const dir = await stopped();
    const a = await resume(dir, { "code-reviewer": [review(0.01)] }, { moreUsd: "0.5" });
    expect(a.code).toBe(3);
    const b = await resume(dir, { "code-reviewer": [review(0.01)] }, { moreUsd: "1" });
    expect(b.code).toBe(0);
    expect(b.calls.map((c) => c.step)).toEqual(["review2"]);
    expect(entries(dir).map((e) => e.usd)).toEqual([0.5, 1]);
    expect(readAddedMoney(dir, RID)).toEqual({ ok: true, units: 15000 });
    expect(stateOf(dir)["status"]).toBe("done");
    expect(JSON.parse(readFileSync(join(dir, FILE), "utf8"))).toMatchObject({ version: 1, run: RID });
  });
});

const MORE_TEXT = "--more-usd needs a number above 0 with at most 2 decimals, such as 2 or 2.50";

/** A refused resume: exit 1, the fixed line, no change under the run folder and `.agents/`, no role call. */
async function refused(dir: string, options: Parameters<typeof resume>[2], io: Parameters<typeof resume>[3] = {}): Promise<string> {
  const snapshot = (): Record<string, string>[] => [folderBytes(dir, ".claude/tmp/workflow-runs"), folderBytes(dir, ".agents")];
  const before = snapshot();
  const r = await resume(dir, { "code-reviewer": [review(0.01)], implementer: [review(0.01)] }, options, io);
  expect(r.code).toBe(1);
  expect(r.calls).toEqual([]);
  expect(snapshot()).toEqual(before);
  return r.lines.filter((l) => l.startsWith("- ")).join("\n");
}

describe("limit1 AC-10: the refusals of --more-usd", () => {
  it.each([".5", "05", "5.", "1e3", "-1", "0", "0.00", "1.234", "abc", ""])("limit1 AC-10: the value %j is refused with the fixed text", async (value) => {
    const dir = await stopped();
    expect(await refused(dir, { moreUsd: value })).toBe(`- ${MORE_TEXT}`);
    expect(existsSync(join(dir, FILE))).toBe(false);
  });

  it("limit1 AC-10: no terminal is refused with the line of the human decisions, and the names include --more-usd", async () => {
    const dir = await stopped();
    const text = await refused(dir, { moreUsd: "2" }, { io: { tty: false } });
    expect(text).toContain("there is no terminal to ask in; --allow-test, --accept-norm and --more-usd are decisions of a human");
    expect(existsSync(join(dir, FILE))).toBe(false);
  });

  it("limit1 AC-10: inside Claude Code is refused", async () => {
    const dir = await stopped();
    const text = await refused(dir, { moreUsd: "2" }, { io: { human: { CLAUDECODE: "1" } } });
    expect(text).toContain("--allow-test, --accept-norm and --more-usd are decisions of a human");
    expect(existsSync(join(dir, FILE))).toBe(false);
  });

  it.each([
    ["not JSON", "{oops", "it is not JSON"],
    ["for another run", JSON.stringify({ version: 1, run: "r-other", added: [{ usd: 1, time: "2026-12-22T10:00:00Z" }] }), `it is for the run "r-other", not for ${RID}`],
  ])("limit1 AC-10: an added money file %s is refused with the fixed text, also with no --more-usd", async (_name, body, why) => {
    const dir = await stopped();
    mkdirSync(join(dir, ".agents/accepted"), { recursive: true });
    writeFileSync(join(dir, FILE), body);
    const line = `- ${FILE} cannot be used (${why}); repair or remove the file, then resume`;
    expect(await refused(dir, { moreUsd: "2" })).toBe(line);
    expect(await refused(dir, {})).toBe(line);
    expect(readFileSync(join(dir, FILE), "utf8")).toBe(body);
  });

  it("limit1 AC-10: a run with $0.01 or more left is refused", async () => {
    const dir = await stopped();
    // A human raised the limit of the workflow after the stop.
    put(dir, ".agents/switchboard/workflows.json", JSON.stringify(workflows(STEPS, { limitUsd: 5 })));
    const text = await refused(dir, { moreUsd: "2" });
    expect(text).toBe("- --more-usd needs a run that is at its money limit; this run has $4.50 left");
    expect(existsSync(join(dir, FILE))).toBe(false);
  });

  it("limit1 AC-10: an n that is not enough is refused, with the smallest n that is", async () => {
    const dir = await stopped();
    const text = await refused(dir, { moreUsd: "0.10" });
    expect(text).toBe("- --more-usd 0.10 is not enough: the run spent $0.50 of its limit $0.01; give at least --more-usd 0.50");
    expect(existsSync(join(dir, FILE))).toBe(false);
  });

  it("limit1 AC-10: the least n that is named is accepted", async () => {
    const dir = await stopped();
    const r = await resume(dir, { "code-reviewer": [review(0.01)] }, { moreUsd: "0.50" });
    expect(r.code).not.toBe(1);
    expect(r.calls.length).toBe(1);
  });

  it("limit1 AC-10: a plain resume of a cost-limit stop with too little left is refused and names the --more-usd to give", async () => {
    const dir = await stopped();
    const text = await refused(dir, {});
    expect(text).toBe(`- the run stopped at its money limit ($0.50 of $0.01); go on with: agent-stack resume ${RID} --more-usd 0.50`);
    expect(existsSync(join(dir, FILE))).toBe(false);
  });

  it("limit1 AC-10: a plain resume after a human lowered limitUsd below the spend is refused the same way", async () => {
    const dir = await stopped();
    put(dir, ".agents/switchboard/workflows.json", JSON.stringify(workflows(STEPS, { limitUsd: 0.02 })));
    const text = await refused(dir, {});
    expect(text).toBe(`- the run stopped at its money limit ($0.50 of $0.02); go on with: agent-stack resume ${RID} --more-usd 0.49`);
  });
});
