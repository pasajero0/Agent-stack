/** driverout1 Task 15b: the tests of the documents no longer ask a document for a fact of the driver. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** Each test file and what it asserted before: the text of the assertion about the driver. */
const ASSERTED: [string, string][] = [
  ["tests/docs/defer1-docs.test.ts", "A gate `limit` appears"],
  ["tests/docs/review1-docs.test.ts", "Under the driver the excerpts come in the reviewer prompt"],
  ["tests/docs/metrics2-readme.test.ts", "for (const f of FILES) expect(entry, f)"],
  ["tests/claude/specs-effort1.test.ts", "toMatch(/routing\\s+cell/)"],
  ["tests/claude/docs-sandbox-linux.test.ts", "The driver started from the chat's Bash (macOS) needs a token file."],
];

describe("driverout1 Task 15b", () => {
  it("driverout1 AC-5: no test asks a document for a driver fact", () => {
    const still = ASSERTED.filter(([file, text]) =>
      readFileSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), "utf8").includes(text),
    );
    expect(still.map(([file]) => file)).toEqual([]);
  });
});
