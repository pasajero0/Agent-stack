import { describe, expect, it } from "vitest";
import { homeProblems, oldPathUses } from "../helpers/moved-paths.js";

// driverout1 Task 2: the run error and the command name helper move to the shared kernel src/shared.
const MOVES: Record<string, string> = {
  "src/run/core/rules/errors.ts": "src/shared/errors.ts",
  "src/run/core/config/command.ts": "src/shared/command.ts",
  "tests/run/command.test.ts": "tests/shared/command.test.ts",
};

describe("driverout1 shared kernel", () => {
  it("driverout1 AC-1: errors.ts, command.ts and command.test.ts are at their new homes", () => {
    expect(homeProblems(MOVES)).toEqual([]);
  });

  it("driverout1 AC-1: no import, mock, URL or config line names an old path of errors.ts or command.ts", () => {
    expect(oldPathUses(MOVES)).toEqual([]);
  });
});
