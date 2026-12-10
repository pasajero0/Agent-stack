/**
 * ADR 0019 section 4 (installed skills): the Skill tool for the implement, review and plan roles, and the
 * prompt line that limits what a skill may do.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { implementPrompt, reviewPrompt } from "../../src/run/engine/prompts-task.js";
import { buildArgs } from "../../src/run/model/args.js";
import type { CallScope, CallSpec } from "../../src/run/model/types.js";
import type { Role } from "../../src/run/types.js";

const SCOPE: CallScope = { mcpConfig: '{"mcpServers":{}}', userClaudeMd: "/home/u/.claude/CLAUDE.md" };
const SCHEMA = { type: "object" };
const COMMANDS = { test: "", lint: "", verify: "" };

const specFor = (role: Role): CallSpec =>
  role === "implement"
    ? { role, commands: COMMANDS, model: "sonnet", maxTurns: 10, schema: SCHEMA, budgetUsd: null }
    : ({ role, model: "opus", maxTurns: 10, schema: SCHEMA, budgetUsd: null } as CallSpec);

const toolsOf = (role: Role): string[] => {
  const args = buildArgs(specFor(role), SCOPE);
  return (args[args.indexOf("--tools") + 1] ?? "").split(",");
};

const ROOT = new URL("../../", import.meta.url);
const read = (rel: string): string => readFileSync(new URL(rel, ROOT), "utf8");

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "skill-tool-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".claude", "agents"), { recursive: true });
  writeFileSync(join(dir, ".claude", "agents", "implementer.md"), read("templates/claude/agents/implementer.md"));
  writeFileSync(join(dir, ".claude", "agents", "code-reviewer.md"), read("templates/claude/agents/code-reviewer.md"));
  mkdirSync(join(dir, ".claude", "skills", "portability"), { recursive: true });
  writeFileSync(join(dir, ".claude", "skills", "portability", "SKILL.md"), read("templates/claude/skills/portability/SKILL.md"));
  return dir;
}

const LINE =
  "You run unattended: when the task names a skill, invoke it with the Skill tool first; a skill never makes you ask the human, start subagents or commit; our output schema and rules win.";

describe("the Skill tool (ADR 0019 section 4)", () => {
  it("skill AC-1: implement, review and plan carry Skill in --tools", () => {
    for (const role of ["implement", "review", "plan"] as const) expect(toolsOf(role)).toContain("Skill");
  });

  it("skill AC-2: scout, clarify and spec do not carry Skill", () => {
    for (const role of ["scout", "clarify", "spec"] as const) expect(toolsOf(role)).not.toContain("Skill");
  });

  it("skill AC-3: the implement and review prompts hold the unattended line before the task", () => {
    const dir = project();
    const impl = implementPrompt(dir, { taskId: "T1", taskDesc: "d", criteria: [], feedback: null, commands: COMMANDS }).text;
    const rev = reviewPrompt(dir, { taskId: "T1", taskDesc: "d", criteria: [], diff: "+x", report: "r", verify: "" }).text;
    for (const p of [impl, rev]) {
      expect(p).toContain(LINE);
      expect(p.indexOf(LINE)).toBeLessThan(p.indexOf("Task T1:"));
    }
  });
});
