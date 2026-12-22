/** driverout1 Task 9: the eval tests and the harness tests that stay do not need the driver. */
import { describe, expect, it } from "vitest";
import { REMOVED, UNTIL_REMOVAL } from "../helpers/removal-files.js";
import { runImports } from "../helpers/run-imports.js";

describe("driverout1 Task 9", () => {
  it("driverout1 AC-3: no test outside tests/run and the files of the removal imports src/run or tests/run", () => {
    const skip = new Set([...REMOVED, ...UNTIL_REMOVAL]);
    const left = runImports(["tests"]).filter((line) => !line.startsWith("tests/run/") && !skip.has(line.slice(0, line.indexOf(":"))));
    expect(left).toEqual([]);
  });
});
