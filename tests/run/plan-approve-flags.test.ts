/** Q2 (plan-approve): the wide-verify and absent-file flags on the plan card. */
import { describe, expect, it } from "vitest";
import { checksAbsent, isWideVerify } from "../../src/run/engine/gates/plan-approve.js";

describe("plan-approve verify flags", () => {
  it("Q2 AC-1: a verify on a folder or the full suite is wide", () => {
    for (const v of ["pnpm test", "pnpm test:fast", "pnpm vitest run", "pnpm vitest run tests/run", 'pnpm vitest run tests/run -t "a|b"',"pnpm typecheck && pnpm test:fast"]) {
      expect(isWideVerify(v), v).toBe(true);
    }
  });

  it("Q2 AC-1: a verify on the task's own test files is not wide", () => {
    for (const v of [
      'pnpm vitest run tests/run/a.test.ts -t "cycle1 AC-(1|3)"',
      "pnpm vitest run tests/run/a.test.ts -t 'cycle1 AC-1'",
      "pnpm vitest run tests/run/a.test.ts --testNamePattern cycle1",
      'pnpm vitest run "tests/run/a.test.ts"',
      "pnpm vitest run tests/run/a.test.ts --reporter dot",
      "pnpm vitest run tests/run/a.test.ts","pnpm vitest run tests/a.test.ts tests/b.spec.ts --reporter=dot", "pnpm typecheck", "test -f a.txt"]) {
      expect(isWideVerify(v), v).toBe(false);
    }
  });

  it("Q2 AC-2: a verify that checks a file is absent is flagged", () => {
    for (const v of ["test ! -f a.txt", "test ! -e a.txt", "! test -f a.txt", "[ ! -f a.txt ]"]) {
      expect(checksAbsent(v), v).toBe(true);
    }
    expect(checksAbsent("test -f a.txt")).toBe(false);
  });
});
