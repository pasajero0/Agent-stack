import { describe, expect, it } from "vitest";
import { homeProblems, oldPathUses } from "../helpers/moved-paths.js";

// driverout1 Task 6: the claude call moves to src/adapters/claude, with fake-claude.mjs to tests/helpers.
const MOVES: Record<string, string> = {
  "src/run/adapters/claude/claude.ts": "src/adapters/claude/claude.ts",
  "src/run/adapters/claude/args.ts": "src/adapters/claude/args.ts",
  "src/run/adapters/claude/types.ts": "src/adapters/claude/types.ts",
  "tests/run/claude.test.ts": "tests/adapters/claude.test.ts",
  "tests/run/claude-abort.test.ts": "tests/adapters/claude-abort.test.ts",
  "tests/run/outer-sandbox.test.ts": "tests/adapters/outer-sandbox.test.ts",
  "tests/run/fake-claude.mjs": "tests/helpers/fake-claude.mjs",
};

describe("driverout1 claude call", () => {
  it("driverout1 AC-1: the claude call, its tests and fake-claude.mjs are at their new homes", () => {
    expect(homeProblems(MOVES)).toEqual([]);
  });

  it("driverout1 AC-1: no import, mock, URL or config line names an old path of the claude call or of fake-claude.mjs", () => {
    expect(oldPathUses(MOVES)).toEqual([]);
  });
});
