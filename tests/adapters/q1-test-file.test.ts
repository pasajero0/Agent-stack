/** driverout1 task 8: the cases of tests/run/q1-test-file.test.ts about the kept argv of a role call. */
import { describe, expect, it } from "vitest";
import { buildArgs, allowedCommandLines } from "../../src/adapters/claude/args.js";
import type { CallSpec } from "../../src/adapters/claude/types.js";

const BASE = { test: "pnpm typecheck && pnpm vitest run", lint: "", verify: "" };
const argsFor = (commands: typeof BASE & { testFile?: string }): string[] => {
  const spec: CallSpec = { role: "implement", commands, model: "sonnet", maxTurns: 60, schema: {}, budgetUsd: null };
  return buildArgs(spec, { mcpConfig: "{}", userClaudeMd: "/x/CLAUDE.md" });
};

describe("Q1: commands.testFile", () => {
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
});
