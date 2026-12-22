import { describe, expect, it } from "vitest";
import { homeProblems, oldPathUses } from "../helpers/moved-paths.js";

// driverout1 Task 3: the git adapter and its index helper move to src/adapters/git; commitlint.conventional.mjs to tests/helpers.
const MOVES: Record<string, string> = {
  "src/run/adapters/git/git.ts": "src/adapters/git/git.ts",
  "src/run/adapters/git/git-index.ts": "src/adapters/git/git-index.ts",
  "tests/run/git.test.ts": "tests/adapters/git.test.ts",
  "tests/run/git-temp-index.test.ts": "tests/adapters/git-temp-index.test.ts",
  "tests/run/commitlint.conventional.mjs": "tests/helpers/commitlint.conventional.mjs",
};

describe("driverout1 git adapter", () => {
  it("driverout1 AC-1: the git adapter, its tests and commitlint.conventional.mjs are at their new homes", () => {
    expect(homeProblems(MOVES)).toEqual([]);
  });

  it("driverout1 AC-1: no import, mock, URL or config line names an old path of the git adapter", () => {
    expect(oldPathUses(MOVES)).toEqual([]);
  });
});
