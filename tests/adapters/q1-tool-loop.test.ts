/** driverout1 task 8: the loop counter of a role call and what callClaude does with it (the driver tested it by runs). */
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { callClaude } from "../../src/adapters/claude/claude.js";
import { trackRepeat, type RepeatState } from "../../src/adapters/claude/result.js";

const FAKE = fileURLToPath(new URL("../helpers/fake-claude.mjs", import.meta.url));
const WARNING = "   warning: the implement role made the same Bash call 5 times in a row";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const tool = (command: string, n: number) => Array.from({ length: n }, () => ({ name: "Bash", input: { command }, closed: true }));

/** One implement call of the fake claude with these tool calls; the warnings and the `loops` of the call file. */
async function call(tools: unknown[]) {
  const dir = mkdtempSync(join(tmpdir(), "tool-loop-"));
  dirs.push(dir);
  chmodSync(FAKE, 0o755);
  const script = join(dir, "script.json");
  writeFileSync(script, JSON.stringify([{ tools, output: {} }]));
  const warnings: string[] = [];
  const out = await callClaude(
    { role: "implement", commands: { test: "", lint: "", verify: "" }, model: "sonnet", maxTurns: 10, schema: {}, budgetUsd: null },
    {
      cwd: dir,
      prompt: "# Role: implement\n",
      runId: "20261222-120000",
      callsDir: join(dir, "calls"),
      callNo: 1,
      timeoutMs: 10_000,
      env: { AGENT_STACK_CLAUDE: FAKE, FAKE_CLAUDE_SCRIPT: script },
      onLoop: (line) => warnings.push(line),
    },
  );
  expect(out.kind).toBe("ok");
  const file = JSON.parse(readFileSync(join(dir, "calls", "1-implement.json"), "utf8")) as { loops?: { tool: string; repeats: number }[] };
  return { warnings, loops: file.loops };
}

describe("Q1: the same tool call 5 times in a row", () => {
  it("Q1 loop: trackRepeat counts a streak across events and ignores other event types", () => {
    const state: RepeatState = { key: null, count: 0 };
    const ev = (input: unknown): unknown => ({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input }] } });
    const hits = [1, 2, 3, 4, 5, 6].flatMap(() => trackRepeat(ev({ a: 1 }), state));
    expect(hits).toEqual(["Edit"]);
    expect(trackRepeat({ type: "user", message: { content: [] } }, state)).toEqual([]);
    expect(trackRepeat(ev({ a: 2 }), state)).toEqual([]);
    expect(state.count).toBe(1);
  });

  it("Q1 loop: 7 equal Bash calls of a role call give one warning and one loops entry in the call file", async () => {
    expect(await call(tool("pnpm test", 7))).toEqual({ warnings: [WARNING], loops: [{ tool: "Bash", repeats: 5 }] });
  });

  it("Q1 loop: 4 equal calls, or 5 with another input between, give no warning", async () => {
    expect(await call([...tool("pnpm test", 4), ...tool("ls", 1), ...tool("pnpm test", 4)])).toEqual({ warnings: [], loops: undefined });
  });
});
