/** The case of tests/hooks/trace.test.ts that pins src/checks/spec-ids.ts, without the run of trace. */
import { describe, expect, it } from "vitest";
import { specAcIds } from "../../src/checks/spec-ids.js";

describe("specAcIds", () => {
  it("v04 AC-12: only `- **AC-n:**` lines are criteria, one id per line", () => {
    const spec = [
      "## Acceptance criteria (EARS)",
      "- **AC-1:** WHEN x, THE SYSTEM SHALL y.",
      "- **AC-2:** IF z, THEN THE SYSTEM SHALL w (partner of AC-1, see AC-9).",
      "- AC-3 is a loose line, not a criterion.",
      "- **AC-4** — bold but no colon, not a criterion.",
      "",
    ].join("\n");
    expect(specAcIds(spec)).toEqual(["AC-1", "AC-2"]);
  });
});
