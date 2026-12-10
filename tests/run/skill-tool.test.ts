import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildArgs } from "../../src/run/adapters/claude/args.js";
import { implementPrompt, reviewPrompt } from "../../src/run/adapters/prompts/prompts-task.js";
import type { CallScope, CallSpec } from "../../src/run/adapters/claude/types.js";
import type { Role } from "../../src/run/core/types/types.js";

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

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "skill-tool-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".claude", "agents"), { recursive: true });
  mkdirSync(join(dir, ".claude", "skills", "portability"), { recursive: true });
  const tpl = (p: string): string => readFileSync(new URL(`../../templates/claude/${p}`, import.meta.url), "utf8");
  writeFileSync(join(dir, ".claude", "agents", "implementer.md"), tpl("agents/implementer.md"));
  writeFileSync(join(dir, ".claude", "agents", "code-reviewer.md"), tpl("agents/code-reviewer.md"));
  writeFileSync(join(dir, ".claude", "skills", "portability", "SKILL.md"), tpl("skills/portability/SKILL.md"));
  return dir;
}

/** The one line of the prompt that starts the skill rule. */
function skillLine(prompt: string): string | undefined {
  return prompt.split(/\r?\n/).find((l) => l.startsWith("You run unattended."));
}

describe("Skill tool", () => {
  it("plan, implement and review have the Skill tool", () => {
    for (const r of ["plan", "implement", "review"] as const) expect(tools(r)).toContain("Skill");
  });

  it("scout, clarify and spec stay without the Skill tool", () => {
    for (const r of ["scout", "clarify", "spec"] as const) expect(tools(r)).not.toContain("Skill");
  });

  it("the implement and review prompts carry the one skill line", () => {
    const dir = project();
    const impl = implementPrompt(dir, { taskId: "T1", taskDesc: "d", criteria: [], feedback: null, commands: { test: "", lint: "", verify: "" } });
    const rev = reviewPrompt(dir, { taskId: "T1", taskDesc: "d", criteria: [], diff: "", report: "", verify: "" });
    const line = skillLine(impl);
    expect(line).toBeDefined();
    expect(line).toMatch(/Skill tool/);
    expect(line).toMatch(/never makes you ask the human, start subagents or commit/);
    expect(line).toMatch(/output schema and rules win/);
    expect(skillLine(rev)).toBe(line);
  });
});
