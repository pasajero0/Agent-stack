/** The cases of tests/run/engine-base-rerun.test.ts that pin src/checks/test-timeouts.ts. */
import { describe, expect, it } from "vitest";
import { onlyTestTimeouts } from "../../src/checks/test-timeouts.js";

const timeout = (name: string, type = "TestTimeoutError"): string =>
  [` FAIL  |fast| tests/a.test.ts > ${name}`, `${type}: Test timed out in 5000ms.`, 'If this is a long-running test, pass "testTimeout".', ""].join("\n");
const assertion = (name: string): string => [` FAIL  tests/a.test.ts > ${name}`, "AssertionError: expected 1 to be 2", ""].join("\n");
const report = (count: number, ...blocks: string[]): string =>
  [
    "   × slow one 5001ms",
    `⎯⎯⎯⎯⎯⎯⎯ Failed Tests ${count} ⎯⎯⎯⎯⎯⎯⎯`,
    "",
    ...blocks.flatMap((b, i) => [b, `⎯⎯⎯⎯⎯⎯⎯⎯[${i + 1}/${blocks.length}]⎯`, ""]),
    " Test Files  1 failed (1)",
    `      Tests  ${count} failed (${count})`,
  ].join("\n");

const TIMEOUTS = report(2, timeout("slow one"), timeout("slow two"));
const MIXED = report(2, timeout("slow one"), assertion("wrong"));

// allow1: the check lives in a script file in .git/; its command is in the default allow list.

describe("defect 134: onlyTestTimeouts", () => {
  it("defect 134: true for timeouts only, with colours, CRLF, the older error name and grouped names", () => {
    expect(onlyTestTimeouts(TIMEOUTS)).toBe(true);
    expect(onlyTestTimeouts(report(1, timeout("a", "Error")))).toBe(true);
    expect(onlyTestTimeouts(TIMEOUTS.replace(/FAIL/g, "\u001b[41mFAIL\u001b[0m").replace(/\n/g, "\r\n"))).toBe(true);
    expect(onlyTestTimeouts(report(2, ` FAIL  tests/a.test.ts > one\n${timeout("two")}`))).toBe(true);
  });

  it("defect 134: false for any other failure, and when it cannot tell", () => {
    expect(onlyTestTimeouts(MIXED)).toBe(false);
    expect(onlyTestTimeouts("FAIL  tests/a.test.ts > one\nTest timed out in 5000ms.")).toBe(false);
    // A failed test is missing from the output.
    expect(onlyTestTimeouts(report(3, timeout("a")))).toBe(false);
    expect(onlyTestTimeouts(report(1, timeout("a").replace("Test timed out", "Hook timed out")))).toBe(false);
    expect(onlyTestTimeouts(`⎯⎯ Failed Suites 1 ⎯⎯\n FAIL  tests/b.test.ts\nError: boom\n${TIMEOUTS}`)).toBe(false);
    expect(onlyTestTimeouts(`${TIMEOUTS}\n⎯⎯⎯ Unhandled Errors ⎯⎯⎯\nError: boom`)).toBe(false);
    expect(onlyTestTimeouts(`${TIMEOUTS}\n     Errors  1 error`)).toBe(false);
  });
});
