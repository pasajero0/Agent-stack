import { describe, it, expect } from "vitest";
import { isRunId, newRunId } from "../../src/shared/run-id.js";

describe("run id and run file", () => {
  it("newRunId is r-<yyyymmdd>-<hhmmss> from the injected date", () => {
    expect(newRunId(new Date(2026, 10, 18, 9, 5, 7))).toBe("r-20261118-090507");
    expect(isRunId("r-20261118-090507")).toBe(true);
    expect(isRunId("../r-20261118-090507")).toBe(false);
  });
});
