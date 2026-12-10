/**
 * Defect 134: is a red vitest run red only because tests hit their time limit? Read from the `Failed Tests N` section
 * of the whole output: every error under its `FAIL` lines must be `Test timed out`. In doubt the answer is no.
 */

/** ANSI escape sequences (colour codes); built from a string so the escape character stays visible. */
const ANSI = new RegExp("\\u001b\\[[0-9;?]*[ -/]*[@-~]", "g");
const HEADER = /^⎯+ Failed Tests (\d+) ⎯+$/;
/** A failure outside the failed tests: a file or hook of a suite, or an error no test owns. */
const OTHER = /^⎯+ (?:Failed Suites|Unhandled|Startup Error)|^\s*Errors\s+\d+ errors?\b/;
const END = /^\s*Test Files\s/;
const FAILED = /^ FAIL /;
const TIMEOUT = /^(?:\w*Error: )?Test timed out in \d+ ?ms/;

export function onlyTestTimeouts(text: string): boolean {
  const lines = text.split("\n").map((l) => l.replace(ANSI, "").replace(/\r$/, ""));
  if (lines.some((l) => OTHER.test(l))) return false;
  let sections = 0;
  for (let i = 0; i < lines.length; i++) {
    const header = HEADER.exec(lines[i]?.trim() ?? "");
    if (header === null) continue;
    sections += 1;
    let named = 0;
    // `FAIL` lines still waiting for their error: tests with the same error share one block.
    let waiting = 0;
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j] ?? "";
      if (END.test(line) || HEADER.test(line.trim())) break;
      if (FAILED.test(line)) {
        named += 1;
        waiting += 1;
      } else if (waiting > 0 && line.trim() !== "") {
        if (!TIMEOUT.test(line)) return false;
        waiting = 0;
      }
    }
    if (waiting > 0 || named < Number(header[1])) return false;
  }
  return sections > 0;
}
