import { describe, expect, it } from "vitest";
import { removedAcTitles } from "../../src/run/listed-changes.js";

/** A full-context diff from marked lines: " " kept, "-" old only, "+" new only. */
const diff = (...lines: string[]): string => ["--- a/t.test.ts", "+++ b/t.test.ts", "@@ -1 +1 @@", ...lines].join("\n");
const TITLE = 'it("AC-3: counts", () => {';

describe("defect 127: only a title or an assertion tied to a criterion is a change", () => {
  it("defect 127: a changed fixture or comment line with an AC id is not flagged", () => {
    expect(removedAcTitles(diff('-const row = { test: "AC-3", type: "Old" };', '+const row = { test: "AC-3", type: "New" };'))).toEqual([]);
    expect(removedAcTitles(diff("-// the test of AC-3 uses Old", "+// the test of AC-3 uses New"))).toEqual([]);
    expect(removedAcTitles(diff('-/* it("AC-3: old") */', '+/* it("AC-3: new") */'))).toEqual([]);
    expect(removedAcTitles(diff(`-const src = 'it("AC-3: a", fn)';`, `+const src = 'it("AC-3: b", fn)';`))).toEqual([]);
    expect(removedAcTitles(diff(" const src = `", '-it("AC-3: in a fixture", fn)', '+it("AC-3: other", fn)', " `;"))).toEqual([]);
    expect(removedAcTitles(diff(` ${TITLE}`, '-  const row: Old = { id: "AC-3" };', '+  const row: New = { id: "AC-3" };', "   expect(row.id).toBe(1);", " });"))).toEqual([]);
  });

  it("defect 127: a renamed or removed title with an AC id is flagged, also describe and .each forms", () => {
    expect(removedAcTitles(diff(`-${TITLE}`, '+it("AC-3: sums", () => {', " });"))).toEqual([TITLE]);
    for (const title of [
      'describe("AC-3: group", () => {',
      'test.each([1, 2])("AC-3: %s", (n) => {',
      'it.runIf(isPosix)("AC-3: posix", () => {',
      'test.each`a | b`("AC-3: $a", () => {',
    ]) {
      expect(removedAcTitles(diff(`-${title}`, " });"))).toEqual([title]);
    }
    expect(removedAcTitles(diff(" it.each([", "   [1],", '-])("AC-3: %s", (n) => {', '+])("renamed %s", (n) => {', " });"))).toEqual(['])("AC-3: %s", (n) => {']);
    expect(removedAcTitles(diff(" it(", '-  "AC-3: long",', '+  "long",', "   () => {},", " );"))).toEqual(['"AC-3: long",']);
  });

  it("defect 127: a changed or removed expect or assert inside an AC test flags its title", () => {
    const change = (from: string, to: string): string[] => removedAcTitles(diff(` ${TITLE}`, "   const n = run();", `-${from}`, `+${to}`, " });"));
    expect(change("  expect(n).toBe(1);", "  expect(n).toBe(2);")).toEqual([TITLE]);
    expect(change("  assert.equal(n, 1);", "  assert.equal(n, 2);")).toEqual([TITLE]);
    expect(change("  await expect(p).rejects.toThrow();", "  expect(p).rejects.toThrow();")).toEqual([TITLE]);
    expect(change("  expect(n).toBe(1);", "  // expect(n).toBe(1);")).toEqual([TITLE]);
    expect(removedAcTitles(diff(` ${TITLE}`, "   expect(n).toEqual({", "-    a: 1,", "+    a: 2,", "   });", " });"))).toEqual([TITLE]);
    expect(removedAcTitles(diff(` ${TITLE}`, "   expect(n)", "-    .toBe(1);", "+    .toBe(2);", " });"))).toEqual([TITLE]);
    expect(removedAcTitles(diff(' describe("AC-3: group", () => {', '   it("sums", () => {', "-    expect(1).toBe(1);", "   });", " });"))).toEqual(['describe("AC-3: group", () => {']);
  });

  it("defect 127: brackets in strings and regexes do not end a test body early", () => {
    const lines = [` ${TITLE}`, '   const s = "})";', "   const r = /\\)\\}/;", "   const t = `", " });", '   ${f(")")}`;', "-  expect(s).toBe(1);", "+  expect(s).toBe(2);", " });"];
    expect(removedAcTitles(diff(...lines))).toEqual([TITLE]);
  });

  it("defect 127: an assertion outside an AC test, a new assertion or a re-indented test is not flagged", () => {
    expect(removedAcTitles(diff(` ${TITLE}`, " });", ' it("other", () => {', "-  expect(1).toBe(1);", "+  expect(1).toBe(2);", " });"))).toEqual([]);
    expect(removedAcTitles(diff(` ${TITLE}`, "   expect(1).toBe(1);", "+  expect(2).toBe(2);", " });"))).toEqual([]);
    expect(
      removedAcTitles(diff(`-${TITLE}`, "-  expect(1).toBe(1);", "-});", '+describe("group", () => {', `+  ${TITLE}`, "+    expect(1).toBe(1);", "+  });", "+});")),
    ).toEqual([]);
  });

  it("defect 127: a changed assert inside a python AC test flags its def line", () => {
    const def = "def test_A0_AC_3_counts():";
    expect(removedAcTitles(diff(` ${def}`, "     # it's counted", "-    assert count() == 1", "+    assert count() == 2"))).toEqual([def]);
    expect(removedAcTitles(diff(` ${def}`, "     assert count() == 1", " def test_other():", "-    assert count() == 1", "+    assert count() == 2"))).toEqual([]);
  });
});
