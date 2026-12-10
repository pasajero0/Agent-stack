import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildArgs, allowedCommandLines } from "../../src/run/model/args.js";
import type { CallSpec } from "../../src/run/model/types.js";
import { loadRunConfig } from "../../src/run/config.js";
import { planPrompt as buildPlan } from "../../src/run/prompts.js";
import { implementPrompt as buildImplement } from "../../src/run/engine/prompts-task.js";

// The builders return { text, workers } (hire1 AC-9); these tests read the text.
const planPrompt = (...a: Parameters<typeof buildPlan>): string => buildPlan(...a).text;
const implementPrompt = (...a: Parameters<typeof buildImplement>): string => buildImplement(...a).text;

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
  implementPrompt(dir, { taskId: "task-1", taskDesc: "d", criteria: [], feedback: null, commands: { ...BASE, ...(testFile === undefined ? {} : { testFile }) } });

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

  it("Q1: --allowedTools allows testFile only with a path that matches a test glob", () => {
    const c = { ...BASE, testFile: "pnpm vitest run", testGlobs: ["*.test.*", "tests/*"] };
    const args = argsFor(c);
    expect(args).toContain("Bash(pnpm vitest run *.test.*)");
    // a folder such as tests/run does not match: `tests/*` becomes `tests/*.*`
    expect(args).toContain("Bash(pnpm vitest run tests/*.*)");
    expect(args).not.toContain("Bash(pnpm vitest run:*)");
    expect(args).not.toContain("Bash(pnpm vitest run tests/*)");
    expect(allowedCommandLines(c)).toContain("- `pnpm vitest run <file>` (only test files: `*.test.*`, `tests/*.*`)");
  });

  it("Q1: --allowedTools allows testFile with a test file path and a -t test name filter", () => {
    const c = { ...BASE, testFile: "pnpm vitest run", testGlobs: ["*.test.*", "tests/*"] };
    const args = argsFor(c);
    expect(args).toContain("Bash(pnpm vitest run *.test.* -t *)");
    expect(args).toContain("Bash(pnpm vitest run tests/*.* -t *)");
    // -t is never allowed without a test file path in front of it
    expect(args).not.toContain("Bash(pnpm vitest run -t *)");
    expect(allowedCommandLines(c)).toContain('- `pnpm vitest run <file> -t "<test name>"` (the same files, one test by name)');
    expect(argsFor({ ...BASE, testFile: "pnpm vitest run" }).some((a) => a.includes("-t *"))).toBe(false);
  });

  it("Q1: testFile with no test glob is not allowed at all", () => {
    const args = argsFor({ ...BASE, testFile: "pnpm vitest run" });
    expect(args.some((a) => a.startsWith("Bash(pnpm vitest run"))).toBe(false);
  });

  it("Q1: the full test command is not offered to implement", () => {
    const c = { ...BASE, testFile: "pnpm vitest run", testGlobs: ["*.test.*"] };
    expect(argsFor(c).some((a) => a.includes(BASE.test))).toBe(false);
    expect(allowedCommandLines(c).join("\n")).not.toContain("pnpm typecheck && pnpm vitest run` (any");
  });

  it("Q1: --allowedTools has no test or testFile entry when testFile is absent or empty", () => {
    for (const c of [BASE, { ...BASE, testFile: "" }]) {
      const args = argsFor(c);
      expect(args).not.toContain("Bash(pnpm vitest run:*)");
      expect(args.filter((a) => a.startsWith("Bash("))).toEqual([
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

  it("Q1: the implement prompt says to run only own test files by name, never a folder or the suite", () => {
    const p = prompt("pnpm vitest run");
    expect(p).toContain("Run only the test files of your own changes, by file name, plus typecheck.");
    expect(p).toContain("Never run a folder, the whole suite or the test command: the driver runs them after the task.");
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
