import { describe, expect, it } from "vitest";
import { homeProblems, oldPathUses } from "../helpers/moved-paths.js";

// driverout1 Task 4: the deprecated marks and the prompt loader move to src/adapters; the allowed memo to tests/helpers.
const MOVES: Record<string, string> = {
  "src/run/adapters/env/deprecated.ts": "src/adapters/env/deprecated.ts",
  "src/run/adapters/prompts/prompt-load.ts": "src/adapters/prompts/prompt-load.ts",
  "tests/run/clean-deprecated.test.ts": "tests/adapters/clean-deprecated.test.ts",
  "tests/run/data-notice.test.ts": "tests/adapters/data-notice.test.ts",
  "tests/run/strip-frontmatter.test.ts": "tests/adapters/strip-frontmatter.test.ts",
  "tests/run/allowed-memo.setup.ts": "tests/helpers/allowed-memo.setup.ts",
  "tests/run/allowed-memo.ts": "tests/helpers/allowed-memo.ts",
  "tests/run/allowed-memo.test.ts": "tests/helpers/allowed-memo.test.ts",
};

describe("driverout1 env and prompts", () => {
  it("driverout1 AC-1: deprecated.ts, prompt-load.ts, their tests and the allowed memo are at their new homes", () => {
    expect(homeProblems(MOVES)).toEqual([]);
  });

  it("driverout1 AC-1: no import, mock, URL or config line names an old path of deprecated.ts, prompt-load.ts or the allowed memo", () => {
    expect(oldPathUses(MOVES)).toEqual([]);
  });
});
