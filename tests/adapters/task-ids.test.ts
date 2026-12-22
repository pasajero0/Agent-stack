/** driverout1 task 8: the case of tests/run/task-ids.test.ts about the kept header, which the runner builds too. */
import { describe, expect, it } from "vitest";
import { normaliseHeader } from "../../src/adapters/git/git.js";

describe("ADR 0015 D2: driver task ids", () => {
  it("ADR 0015 D2: a commit subject that repeats the stage and a dashed id is cleaned", () => {
    expect(normaliseHeader("fix", "A3", "A3 task-1: mend it")).toBe("fix(a3): mend it");
    expect(normaliseHeader("fix", "A3", "A3 fix-2: mend it")).toBe("fix(a3): mend it");
    expect(normaliseHeader("fix", "A3", "A3 T2: mend it")).toBe("fix(a3): mend it");
  });
});
