import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildArgs, allowedCommandLines, type CallSpec } from "../../src/run/claude.js";
import { loadRunConfig } from "../../src/run/config.js";
import { implementPrompt, planPrompt } from "../../src/run/prompts.js";

const ROOT = new URL("../../", import.meta.url);
const ROUTING: unknown = JSON.parse(readFileSync(new URL("templates/claude/_routing.json", ROOT), "utf8"));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "q1-testfile-"));
  mkdirSync(join(dir, ".claude", "agents"), { recursive: true });
  writeFileSync(join(dir, ".claude", "agents", "implementer.md"), readFileSync(new URL("templates/claude/agents/implementer.md", ROOT), "utf8"));
  // checks1 AC-5: the implement prompt needs the shipped portability skill.
  mkdirSync(join(dir, ".claude", "skills", "portability"), { recursive: true });
  writeFileSync(join(dir, ".claude", "skills", "portability", "SKILL.md"), readFileSync(new URL("templates/claude/skills/portability/SKILL.md", ROOT), "utf8"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const writeGates = (commands: unknown) => writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ routing: ROUTING, commands }));

const BASE = { test: "pnpm typecheck && pnpm vitest run", lint: "", verify: "" };
const argsFor = (commands: typeof BASE & { testFile?: string }): string[] => {
  const spec: CallSpec = { role: "implement", commands, model: "sonnet", maxTurns: 60, schema: {}, budgetUsd: null };
  return buildArgs(spec, { mcpConfig: "{}", userClaudeMd: "/x/CLAUDE.md" });
};
const prompt = (testFile?: string) =>
  implementPrompt(dir, { taskId: "Q1", taskDesc: "d", criteria: [], feedback: null, commands: { ...BASE, ...(testFile === undefined ? {} : { testFile }) } });

describe("Q1: commands.testFile", () => {
  it("Q1: the config reads commands.testFile when it is set", () => {
    writeGates({ test: "pnpm test", lint: "", testFile: "pnpm vitest run" });
    expect(loadRunConfig(dir).commands.testFile).toBe("pnpm vitest run");
  });

  it("Q1: the config has no testFile when it is absent or empty", () => {
    writeGates({ test: "pnpm test", lint: "" });
    expect(loadRunConfig(dir).commands).toEqual({ test: "pnpm test", lint: "" });
    writeGates({ test: "pnpm test", lint: "", testFile: "  " });
    expect(loadRunConfig(dir).commands.testFile).toBeUndefined();
  });

  it("Q1: a testFile that is not a string refuses the run", () => {
    writeGates({ test: "pnpm test", lint: "", testFile: 5 });
    expect(() => loadRunConfig(dir)).toThrow(/commands\.testFile/);
  });

  it("Q1: --allowedTools has the testFile prefix when it is set", () => {
    const args = argsFor({ ...BASE, testFile: "pnpm vitest run" });
    expect(args).toContain("Bash(pnpm vitest run:*)");
    expect(allowedCommandLines({ ...BASE, testFile: "pnpm vitest run" })).toContain("- `pnpm vitest run` (any arguments)");
  });

  it("Q1: --allowedTools is as before when testFile is absent or empty", () => {
    for (const c of [BASE, { ...BASE, testFile: "" }]) {
      const args = argsFor(c);
      expect(args).not.toContain("Bash(pnpm vitest run:*)");
      expect(args.filter((a) => a.startsWith("Bash("))).toEqual([
        `Bash(${BASE.test}:*)`,
        "Bash(git status:*)",
        "Bash(git diff:*)",
        "Bash(git log:*)",
        "Bash(git show:*)",
      ]);
    }
  });

  it("Q1: the implement prompt says how to run one test file, and not to use the test command for it", () => {
    const p = prompt("pnpm vitest run");
    expect(p).toContain("To run one test file, use `pnpm vitest run <file>`.");
    expect(p).toContain("may run the whole suite");
    expect(p).toContain("do not run the full test command, the driver runs it after you");
  });

  it("Q1: the implement prompt has no one-file line when testFile is absent", () => {
    expect(prompt()).not.toContain("To run one test file");
  });

  it("Q1: the plan prompt forbids a run-every-check task and a verify with bin/health", () => {
    const skillDir = join(dir, ".claude", "skills", "plan");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, "SKILL.md"), readFileSync(new URL("templates/claude/skills/plan/SKILL.md", ROOT), "utf8"));
    const p = planPrompt(dir, { stage: "s", title: "t" });
    expect(p).toContain("only work is to run every check");
    expect(p).toContain("must not call `.claude/bin/health`");
    const skill = readFileSync(new URL("templates/claude/skills/plan/SKILL.md", ROOT), "utf8");
    expect(skill).toContain("No task whose only work is to run every check");
  });
});
