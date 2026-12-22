/** The run mark `AGENT_STACK_OWNER` (stop1 AC-1, AC-23). Spec: docs/specs/stop1/SPEC.md, "The run mark". */
import { describe, expect, it } from "vitest";
import { ownerValue } from "../../src/adapters/process/leftovers.js";

const RUN = "r-20261128-031500";
const tok = (n: number): string => `r-20261101-0000${String(n).padStart(2, "0")}:${100 + n}`;

describe("ownerValue: the value of the run mark", () => {
  it("stop1 AC-1: with nothing inherited the value is the own token <run id>:<pid>", () => {
    expect(ownerValue(undefined, RUN, 4242)).toBe(`${RUN}:4242`);
    expect(ownerValue("", RUN, 4242)).toBe(`${RUN}:4242`);
  });

  it("stop1 AC-1: the valid inherited tokens come first, in their order, then the own token, joined by ,", () => {
    expect(ownerValue(`${tok(1)},${tok(2)}`, RUN, 4242)).toBe(`${tok(1)},${tok(2)},${RUN}:4242`);
  });

  it("stop1 AC-23: parts that are not mark tokens are dropped", () => {
    const inherited = [
      "junk",
      tok(1),
      "",
      "check:42",
      "r-20261101-000000:0",
      "r-2026110-000000:5",
      ` ${tok(2)}`,
      "r-20261101-000000:7 FOO=1",
      tok(3),
    ].join(",");
    expect(ownerValue(inherited, RUN, 4242)).toBe(`${tok(1)},${tok(3)},${RUN}:4242`);
  });

  it("stop1 AC-23: with 7 inherited tokens all 7 stay and the own token makes 8", () => {
    const seven = [1, 2, 3, 4, 5, 6, 7].map(tok);
    expect(ownerValue(seven.join(","), RUN, 4242)).toBe([...seven, `${RUN}:4242`].join(","));
  });

  it("stop1 AC-23: with 8 or more inherited tokens the last 7 stay and the own token is added (8 in all)", () => {
    for (const n of [8, 12]) {
      const all = Array.from({ length: n }, (_, i) => tok(i + 1));
      const value = ownerValue(all.join(","), RUN, 4242).split(",");
      expect(value).toHaveLength(8);
      expect(value).toEqual([...all.slice(-7), `${RUN}:4242`]);
    }
  });

  it("stop1 AC-23: invalid parts do not count toward the 8", () => {
    const eight = Array.from({ length: 8 }, (_, i) => tok(i + 1));
    const mixed = eight.flatMap((t) => [t, "junk"]).join(",");
    expect(ownerValue(mixed, RUN, 4242)).toBe([...eight.slice(-7), `${RUN}:4242`].join(","));
  });
});
