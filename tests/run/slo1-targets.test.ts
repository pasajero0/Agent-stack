import { describe, it, expect, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driverTargetDefaults } from "../../src/claude/gates.js";
import { readDriverTargets } from "../../src/run/core/config/targets.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function project(gates?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "slo1-targets-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".claude"));
  if (gates !== undefined) writeFileSync(join(dir, ".claude", "gates.json"), gates);
  return dir;
}

const TIME_DEFAULTS = { workMinPerTaskS: 20, workMinPerTaskM: 20, workMinPerTaskL: 20 };
const DEFAULTS = { firstPass: 0.75, finished: 0.9, noStop: 0.6, attemptsPerTask: 1.3, costPerTask: 2, ...TIME_DEFAULTS };

describe("slo1 targets", () => {
  it("slo1 AC-3: the defaults are the five values of D3 plus the time targets", () => {
    expect(driverTargetDefaults()).toEqual(DEFAULTS);
    expect(driverTargetDefaults()).not.toBe(driverTargetDefaults());
  });

  it("slo1 AC-3: each field is taken apart, a missing field is the default", () => {
    const dir = project(JSON.stringify({ driverTargets: { firstPass: 0.5, costPerTask: 0 } }));
    const r = readDriverTargets(dir);
    expect(r.targets).toEqual({ ...DEFAULTS, firstPass: 0.5, costPerTask: 0 });
    expect(r.warnings).toEqual([]);
  });

  it("slo1 AC-10: a missing, unreadable or non-JSON gates.json gives the defaults, no warning", () => {
    for (const dir of [project(), project("not json"), project("{}"), project(JSON.stringify({ driverTargets: {} }))]) {
      expect(readDriverTargets(dir)).toEqual({ targets: DEFAULTS, warnings: [] });
    }
  });

  it("slo1 AC-10: null, an array or a scalar is not an object", () => {
    for (const v of [null, [], [1], 5, "x"]) {
      const r = readDriverTargets(project(JSON.stringify({ driverTargets: v })));
      expect(r.targets).toEqual(DEFAULTS);
      expect(r.warnings).toEqual(["gates.json → driverTargets is not an object; using the defaults"]);
    }
  });

  it("slo1 AC-10: a bad field warns and takes its default; the others stay", () => {
    const dir = project(
      JSON.stringify({ driverTargets: { firstPass: 1.5, finished: "x", noStop: -0.1, attemptsPerTask: 0.9, costPerTask: -1, } })
    );
    const r = readDriverTargets(dir);
    expect(r.targets).toEqual(DEFAULTS);
    expect(r.warnings).toEqual([
      "gates.json → driverTargets.firstPass 1.5 is not valid; using 0.75",
      'gates.json → driverTargets.finished "x" is not valid; using 0.9',
      "gates.json → driverTargets.noStop -0.1 is not valid; using 0.6",
      "gates.json → driverTargets.attemptsPerTask 0.9 is not valid; using 1.3",
      "gates.json → driverTargets.costPerTask -1 is not valid; using 2",
    ]);
  });

  it("slo1 AC-10: the range ends are valid", () => {
    const dir = project(JSON.stringify({ driverTargets: { firstPass: 0, finished: 1, noStop: 1, attemptsPerTask: 1, costPerTask: 0 } }));
    const r = readDriverTargets(dir);
    expect(r.targets).toEqual({ firstPass: 0, finished: 1, noStop: 1, attemptsPerTask: 1, costPerTask: 0, ...TIME_DEFAULTS });
    expect(r.warnings).toEqual([]);
  });
});
