/** driverout1 task 8: the cases of tests/run/skill-tool.test.ts about the kept argv of a role call. */
import { describe, expect, it } from "vitest";
import { buildArgs } from "../../src/adapters/claude/args.js";
import type { CallScope, CallSpec } from "../../src/adapters/claude/types.js";

type Role = CallSpec["role"];

type Common = Pick<CallSpec, "model" | "maxTurns" | "schema" | "budgetUsd">;
const COMMON: Common = { model: "opus", maxTurns: 5, schema: {}, budgetUsd: null };
const SCOPE: CallScope = { mcpConfig: '{"mcpServers":{}}', userClaudeMd: "/h/.claude/CLAUDE.md" };

/** A non-implement spec: it carries no commands. */
const spec = (role: Exclude<Role, "implement">): CallSpec => ({ role, ...COMMON });

/** An implement spec: commands are required. */
const impl = (): CallSpec => ({ role: "implement", commands: { test: "", lint: "", verify: "" }, ...COMMON });

function tools(role: Role): string[] {
  const args = buildArgs(role === "implement" ? impl() : spec(role), SCOPE);
  return (args[args.indexOf("--tools") + 1] ?? "").split(",");
}

describe("Skill tool", () => {
  it("plan, implement and review have the Skill tool", () => {
    for (const r of ["plan", "implement", "review"] as const) expect(tools(r)).toContain("Skill");
  });

  it("scout, clarify and spec stay without the Skill tool", () => {
    for (const r of ["scout", "clarify", "spec"] as const) expect(tools(r)).not.toContain("Skill");
  });
});
