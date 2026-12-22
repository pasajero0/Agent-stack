import { describe, expect, it } from "vitest";
import { homeProblems, oldPathUses } from "../helpers/moved-paths.js";

// driverout1 Task 5: the results of a claude call move to src/adapters/claude.
const MOVES: Record<string, string> = {
  "src/run/core/types/types-call.ts": "src/adapters/claude/types-call.ts",
  "src/run/core/rules/call-result.ts": "src/adapters/claude/call-result.ts",
  "src/run/adapters/claude/result.ts": "src/adapters/claude/result.ts",
  "src/run/adapters/claude/stream-lines.ts": "src/adapters/claude/stream-lines.ts",
  "src/run/adapters/claude/test-permissions.ts": "src/adapters/claude/test-permissions.ts",
};

describe("driverout1 claude results", () => {
  it("driverout1 AC-1: the result files of a claude call are at their new homes", () => {
    expect(homeProblems(MOVES)).toEqual([]);
  });

  it("driverout1 AC-1: no import, mock, URL or config line names an old path of the result files of a claude call", () => {
    expect(oldPathUses(MOVES)).toEqual([]);
  });
});
