import { describe, expect, it } from "vitest";
import { testFileCommands, testFileTargets } from "../../src/run/blocks/check/test-files.js";

const GLOBS = ["*.test.*", "*.spec.*", "tests/*"];
const CMD = "pnpm vitest run";

describe("defect 156: a test helper is not a test file command target", () => {
  it("156 a helper alone gives no test file command", () => {
    const targets = testFileTargets(["tests/arch/card-tree.ts"], GLOBS);
    expect(targets).toEqual([]);
    expect(testFileCommands(CMD, targets)).toEqual([]);
  });

  it("156 a helper with a real test file gives a command with the test file only", () => {
    const targets = testFileTargets(["tests/arch/card-tree.ts", "tests/arch/card.test.ts"], GLOBS);
    expect(targets).toEqual(["tests/arch/card.test.ts"]);
    const cmds = testFileCommands(CMD, targets);
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toContain("card.test.ts");
    expect(cmds[0]).not.toContain("card-tree");
  });

  it("156 a project with only folder globs keeps every file", () => {
    const files = ["tests/arch/card-tree.ts", "tests/a.test.ts"];
    expect(testFileTargets(files, ["tests/*"])).toEqual(files);
  });
});
