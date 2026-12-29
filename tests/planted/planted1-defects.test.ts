import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listProblems } from "../../src/planted/list.js";

const DEFECTS_FILE = join(import.meta.dirname, "..", "..", "evals", "planted", "defects.json");
const BASES = ["report-decisions", "report-lines", "decisions-text", "records", "installed", "watched-files", "task-runs", "stops-by-kind", "error-budget", "code-passes"];
const TYPES = ["condition", "boundary", "missing-check", "wrong-value", "error-path", "removed-call"];

const list: Array<Record<string, string>> = JSON.parse(readFileSync(DEFECTS_FILE, "utf8"));

const countBy = (key: string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const e of list) counts.set(e[key] ?? "", (counts.get(e[key] ?? "") ?? 0) + 1);
  return counts;
};

describe("planted1 defects list", () => {
  it("planted1 AC-8: the list has 30 entries with 30 different ids", () => {
    expect(list).toHaveLength(30);
    expect(new Set(list.map((e) => e["id"])).size).toBe(30);
  });

  it("planted1 AC-8: each of the 6 types has 5 entries", () => {
    const counts = countBy("type");
    expect([...counts.keys()].sort()).toEqual([...TYPES].sort());
    for (const t of TYPES) expect(counts.get(t)).toBe(5);
  });

  it("planted1 AC-8: each of the 10 bases has 3 entries, and the base ids are exactly the 10 ids", () => {
    const counts = countBy("base");
    expect([...counts.keys()].sort()).toEqual([...BASES].sort());
    for (const b of BASES) expect(counts.get(b)).toBe(3);
  });

  it("planted1 AC-8: an id is the type and a number, and replace differs from find", () => {
    for (const e of list) {
      expect(e["id"]).toMatch(new RegExp(`^${e["type"]}-\\d+$`));
      expect(e["replace"]).not.toBe(e["find"]);
    }
  });

  it("planted1 AC-8: the list finds no problem with the checks of the list", () => {
    expect(listProblems(list)).toEqual([]);
  });
});
