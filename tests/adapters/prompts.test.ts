/** driverout1 task 8: the cases of tests/run/prompts.test.ts about the kept loaders of skills and agents. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadAgent, loadSkill } from "../../src/adapters/prompts/prompt-load.js";
import { RunError } from "../../src/shared/errors.js";

const AGENT = "---\nname: code-reviewer\nmodel: opus\n---\n\nYou are a code reviewer. RULE-X: every issue needs evidence.\n";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), "prompts-load-"));
  dirs.push(dir);
  return dir;
}

/** A project with `.claude/agents/<name>.md`. */
function agentProject(name = "code-reviewer", body = AGENT): string {
  const dir = temp();
  mkdirSync(join(dir, ".claude", "agents"), { recursive: true });
  writeFileSync(join(dir, ".claude", "agents", `${name}.md`), body);
  return dir;
}

function project(skill: string, body: string): string {
  const dir = temp();
  mkdirSync(join(dir, ".claude", "skills", skill), { recursive: true });
  writeFileSync(join(dir, ".claude", "skills", skill, "SKILL.md"), body);
  return dir;
}

describe("loadSkill", () => {
  it("v04 AC-4: embeds the skill and fills $ARGUMENTS and ${CLAUDE_SKILL_DIR}", () => {
    const dir = project("spec", "# Spec for $ARGUMENTS\nsee ${CLAUDE_SKILL_DIR}/template.md and $ARGUMENTS");
    const text = loadSkill(dir, "spec", "A1 title");
    expect(text).toBe(`# Spec for A1 title\nsee ${join(dir, ".claude", "skills", "spec")}/template.md and A1 title`);
  });

  it("v04 AC-4: a missing skill is a RunError with exit code 1", () => {
    const dir = temp();
    try {
      loadSkill(dir, "plan", "A1");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(RunError);
      expect((e as RunError).exitCode).toBe(1);
    }
  });
});

describe("loadAgent", () => {
  it("v04 AC-67: the frontmatter is removed with CRLF, a BOM or none at all; an empty body is out of date", () => {
    const body = (text: string): string => loadAgent(agentProject("x", text), "x");
    expect(body("---\r\nname: x\r\n---\r\nRules here.\r\n")).toBe("Rules here.");
    expect(body("\uFEFF---\nname: x\n---  \nRules here.\n")).toBe("Rules here.");
    expect(body("Rules here.\n---\nmore\n")).toBe("Rules here.\n---\nmore");
    expect(() => body("---\nname: x\n---\n\n")).toThrow(/agent .*x\.md is out of date: no rules \(run agent-stack update --force, or add it\)/);
  });

  it("v04 AC-67: a missing code-reviewer agent is a RunError with exit code 1 that says to run generate", () => {
    const dir = agentProject("other");
    try {
      loadAgent(dir, "code-reviewer");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(RunError);
      expect((e as RunError).exitCode).toBe(1);
      expect((e as RunError).message).toBe(`agent not found: ${join(dir, ".claude", "agents", "code-reviewer.md")} (run agent-stack update)`);
    }
  });
});
