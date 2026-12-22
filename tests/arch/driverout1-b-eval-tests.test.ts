/** driverout1 Task 9: the eval tests and the harness tests that stay do not need the driver. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runImports } from "../helpers/run-imports.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));

const DRIVER_EVAL = ["answers", "cell", "cleanup-off", "driver-tries"].map((n) => `tests/eval/${n}.test.ts`);

/** The test files that the removal (Task 11) deletes; a listed file that is gone later is fine. */
const REMOVED = [
  ...["drive1-chat-mode", "drive1-docs", "drive1-parts", "drive1-pipeline", "specs-drive1", "drive-skill-cases"].map((n) => `tests/claude/${n}.test.ts`),
  "tests/docs/metrics2-drive-skill.test.ts",
  "tests/docs/metrics1-readme.test.ts",
  "tests/hooks/run-status.test.ts",
  "tests/hooks/awake-leftover.test.ts",
  ...DRIVER_EVAL,
];
/** Stay, and Task 11 edits them: the columns of the driver tables, and the case "share one answer" of the driver's memo. */
const UNTIL_REMOVAL = ["tests/docs/metrics2-readme.test.ts", "tests/arch/driverout1-b-process.test.ts"];

/** These cases start the eval script without --runner on purpose; Task 12 takes their driver half. */
const NO_RUNNER = ["tests/eval/runner-flag.test.ts", "tests/eval/runner-results.test.ts"];

describe("driverout1 Task 9", () => {
  it("driverout1 AC-3: no test outside tests/run and the files of the removal imports src/run or tests/run", () => {
    const skip = new Set([...REMOVED, ...UNTIL_REMOVAL]);
    const left = runImports(["tests"]).filter((line) => !line.startsWith("tests/run/") && !skip.has(line.slice(0, line.indexOf(":"))));
    expect(left).toEqual([]);
  });

  it("driverout1 AC-5: no eval test outside the four driver files starts the run command", () => {
    // A try starts only after --yes or an answer on stdin; without --runner that try is `agent-stack run`.
    const starts = /"--yes"|\binput:/;
    const found: string[] = [];
    for (const name of readdirSync(join(REPO, "tests", "eval"))) {
      const file = `tests/eval/${name}`;
      if (!name.endsWith(".test.ts") || name.startsWith("release-check") || DRIVER_EVAL.includes(file) || NO_RUNNER.includes(file)) continue;
      const lines = readFileSync(join(REPO, file), "utf8").split("\n");
      lines.forEach((line, i) => {
        if (starts.test(line) && !line.includes('"--runner"')) found.push(`${file}:${i + 1}`);
      });
    }
    expect(found).toEqual([]);
    for (const file of NO_RUNNER) expect(existsSync(join(REPO, file)), file).toBe(true);
  });
});
