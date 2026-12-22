/** driverout1 task 8: the cases of tests/run/scout-call.test.ts about the kept argv of the scout. */
import { describe, expect, it } from "vitest";
import { buildArgs } from "../../src/adapters/claude/args.js";
import type { CallScope, CallSpec } from "../../src/adapters/claude/types.js";

/** buildArgs passes the schema through: any object with a nested part shows that. */
const SCHEMA = { type: "object", required: ["entries"], properties: { entries: { type: "array", items: { type: "object" } } } };

const SCOPE: CallScope = { mcpConfig: '{"mcpServers":{}}', userClaudeMd: "/home/u/.claude/CLAUDE.md" };

const scout = (over: Partial<Extract<CallSpec, { role: "scout" }>> = {}): CallSpec => ({
  role: "scout",
  model: "haiku",
  effort: "low",
  maxTurns: 30,
  schema: SCHEMA,
  budgetUsd: null,
  ...over,
});

const valueAfter = (args: string[], name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

describe("buildArgs for the scout (scout1 AC-2)", () => {
  it("scout1 AC-2: the scout gets its model, --effort right after --model, read-only tools, default mode, no --allowedTools", () => {
    const args = buildArgs(scout(), SCOPE);
    const m = args.indexOf("--model");
    expect(args[m + 1]).toBe("haiku");
    expect(args[m + 2]).toBe("--effort");
    expect(args[m + 3]).toBe("low");
    expect(valueAfter(args, "--tools")).toBe("Read,Glob,Grep");
    expect(valueAfter(args, "--permission-mode")).toBe("default");
    expect(args).not.toContain("--allowedTools");
    expect(JSON.parse(valueAfter(args, "--json-schema") ?? "null")).toEqual(SCHEMA);
  });

  it("scout1 AC-2: a scout spec without effort passes no --effort", () => {
    const { effort: _e, ...rest } = scout() as Extract<CallSpec, { role: "scout" }>;
    expect(buildArgs(rest, SCOPE)).not.toContain("--effort");
  });

  it("scout1 AC-2: implement still gets --effort right after --model", () => {
    const args = buildArgs(
      { role: "implement", commands: { test: "", lint: "", verify: "" }, model: "sonnet", effort: "high", maxTurns: 60, schema: {}, budgetUsd: null },
      SCOPE
    );
    const m = args.indexOf("--model");
    expect(args.slice(m, m + 4)).toEqual(["--model", "sonnet", "--effort", "high"]);
  });
});
