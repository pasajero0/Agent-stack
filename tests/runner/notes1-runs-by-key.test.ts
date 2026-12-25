import { describe, expect, it } from "vitest";
import { runsByKey } from "../../src/runner/runs-by-key.js";

describe("runsByKey", () => {
  it("notes1 AC-3: groups in the order a key is first met, each run id once", () => {
    const items = ["a/r1", "b/r2", "a/r2", "a/r1"].map((s) => {
      const [key, run] = s.split("/") as [string, string];
      return { key, run };
    });
    const groups = runsByKey(items, (i) => i.key, (i) => i.run);
    expect(groups.map((g) => ({ key: g.item.key, runs: g.runs }))).toEqual([
      { key: "a", runs: ["r1", "r2"] },
      { key: "b", runs: ["r2"] },
    ]);
  });
});
