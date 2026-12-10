import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { trackRepeat, type RepeatState } from "../../src/run/adapters/claude/result.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Json, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const tool = (name: string, command: string, n: number): Json[] => Array.from({ length: n }, () => ({ name, input: { command }, closed: true }));
const WARNING = /warning: the implement role made the same Bash call 5 times in a row/g;

const runDirOf = (r: Repo): string => join(r.dir, ".claude/tmp/runs", r.run().id);
const progress = (r: Repo): string => readFileSync(join(runDirOf(r), "progress.log"), "utf8");
const callFile = (r: Repo): { loops?: { tool: string; repeats: number }[] } =>
  JSON.parse(readFileSync(join(runDirOf(r), "calls", "1-implement.json"), "utf8")) as { loops?: { tool: string; repeats: number }[] };

async function runWith(r: Repo, tools: Json[]): Promise<void> {
  r.script([{ ...impl({ writes: { "notes.txt": "n\n" } }), tools }]);
  expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
}

describe("Q1: the same tool call 5 times in a row", () => {
  it("Q1 loop: 5 equal Bash calls give one warning line in progress.log and a loops entry in the call file", async () => {
    const r = repo();
    await runWith(r, tool("Bash", "pnpm test", 5));
    expect(progress(r).match(WARNING)).toHaveLength(1);
    expect(callFile(r).loops).toEqual([{ tool: "Bash", repeats: 5 }]);
  });

  it("Q1 loop: 4 equal calls, or 5 with another input between, give no warning", async () => {
    const r = repo();
    await runWith(r, [...tool("Bash", "pnpm test", 4), ...tool("Bash", "ls", 1), ...tool("Bash", "pnpm test", 4)]);
    expect(progress(r)).not.toContain("warning:");
    expect(callFile(r).loops).toBeUndefined();
  });

  it("Q1 loop: 7 equal calls give the warning once", async () => {
    const r = repo();
    await runWith(r, tool("Bash", "pnpm test", 7));
    expect(progress(r).match(WARNING)).toHaveLength(1);
  });

  it("Q1 loop: trackRepeat counts a streak across events and ignores other event types", () => {
    const state: RepeatState = { key: null, count: 0 };
    const ev = (input: unknown): unknown => ({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input }] } });
    const hits = [1, 2, 3, 4, 5, 6].flatMap(() => trackRepeat(ev({ a: 1 }), state));
    expect(hits).toEqual(["Edit"]);
    expect(trackRepeat({ type: "user", message: { content: [] } }, state)).toEqual([]);
    expect(trackRepeat(ev({ a: 2 }), state)).toEqual([]);
    expect(state.count).toBe(1);
  });
});
