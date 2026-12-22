/** The cases of the driver tests (plan-file, prompts, taskplan1-brief) that pin src/checks/never-fails.ts. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { neverFails } from "../../src/checks/never-fails.js";

describe("neverFails", () => {
  const never: [string, string][] = [
    ["pnpm test || true", "|| true"],
    ["pnpm test ||true", "|| true"],
    ["pnpm test || :", "|| :"],
    ["test -f x || echo missing", "|| echo"],
    ["pnpm test || exit 0", "|| exit 0"],
    ["pnpm test; true", "; true"],
    ["pnpm test ; exit 0", "; exit 0"],
    ["set +e; pnpm test", "set +e"],
    ["set +o errexit; pnpm test", "set +o errexit"],
    ["pnpm test | tee test.log", "| tee"],
    ["pnpm test | cat", "| cat"],
    ["pnpm test\ntrue", "a last line true"],
    ["pnpm test\n  exit 0\n", "a last line exit 0"],
  ];
  for (const [verify, pattern] of never) {
    it(`v04 AC-65: ${JSON.stringify(verify)} cannot fail, by the pattern ${pattern}`, () => {
      expect(neverFails(verify)).toBe(pattern);
    });
  }

  const fine = [
    'pnpm vitest run x -t "true value"',
    "node --test a.test.js",
    "test -f a.test.ts && pnpm vitest run a.test.ts",
    "pnpm test || pnpm test:retry",
    "true",
    ".claude/bin/trace && .claude/bin/health && pnpm test",
    "grep -q trueValue src/a.ts",
    "test -f x 2>/dev/null || exit 1",
    "pnpm test 2>/dev/null",
  ];
  for (const verify of fine) {
    it(`v04 AC-65: ${JSON.stringify(verify)} is a verify that can fail`, () => {
      expect(neverFails(verify)).toBeNull();
    });
  }

  it("0.4.5: a verify that is only `true` is not one that cannot fail", () => {
    expect(neverFails("true")).toBeNull();
  });

  it("taskplan1 AC-7: a verify that never fails is found", () => {
    expect(neverFails("pnpm vitest run a.test.ts; true")).toBe("; true");
  });
});

describe("the plan skill and neverFails", () => {
  const skill = readFileSync(new URL("../../templates/claude/skills/plan/SKILL.md", import.meta.url), "utf8").replace(/\s+/g, " ");
  const rule = /\*\*`verify` must be able to fail\.\*\*(.*?)such a command/.exec(skill)?.[1] ?? "";
  const lastLine = /no last line (.*)$/.exec(rule)?.[1] ?? "";
  const names = (text: string): string[] => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]!.replace(/\\\|/g, "|"));
  const inline = names(rule.slice(0, rule.length - lastLine.length));

  it("driverout1 AC-5: the skill names at least the forms it named before", () => {
    expect(inline.length).toBeGreaterThanOrEqual(10);
    expect(names(lastLine).length).toBeGreaterThanOrEqual(2);
  });

  for (const form of inline) {
    it(`driverout1 AC-5: the form ${form} that the plan skill names is refused`, () => {
      expect(neverFails(`pnpm test ${form}`)).not.toBeNull();
    });
  }
  for (const form of names(lastLine)) {
    it(`driverout1 AC-5: a last line ${form}, as the plan skill names it, is refused`, () => {
      expect(neverFails(`pnpm test\n${form}`)).not.toBeNull();
    });
  }
});
