import { describe, it, expect, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { driverTargetDefaults } from "../../src/claude/gates.js";
import { readDriverTargets } from "../../src/run/targets.js";
import { statsRun } from "../../src/run/stats/run.js";

const FIELDS = ["workMinPerTaskS", "workMinPerTaskM", "workMinPerTaskL"] as const;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function project(driverTargets?: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "time-targets-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".claude"));
  if (driverTargets !== undefined) writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ driverTargets }));
  return dir;
}

async function stats(dir: string, json: boolean): Promise<string[]> {
  const lines: string[] = [];
  await statsRun({ projectDir: dir, json, now: new Date("2026-01-01T00:00:00Z"), out: (l) => lines.push(l) });
  return lines;
}

describe("time targets", () => {
  it("time targets: the default is 20 work minutes for each size", () => {
    expect(driverTargetDefaults()).toMatchObject({ workMinPerTaskS: 20, workMinPerTaskM: 20, workMinPerTaskL: 20 });
  });

  it("time targets: each size is read apart, a missing one is the default", () => {
    const r = readDriverTargets(project({ workMinPerTaskS: 5, workMinPerTaskL: 45.5 }));
    expect(r.targets).toMatchObject({ workMinPerTaskS: 5, workMinPerTaskM: 20, workMinPerTaskL: 45.5 });
    expect(r.warnings).toEqual([]);
  });

  it("time targets: a bad value warns and takes the default", () => {
    for (const bad of [0, -1, "20", null, [], {}]) {
      for (const field of FIELDS) {
        const r = readDriverTargets(project({ [field]: bad }));
        expect(r.targets[field]).toBe(20);
        expect(r.warnings).toEqual([`gates.json → driverTargets.${field} ${JSON.stringify(bad)} is not valid; using 20`]);
      }
    }
  });

  it("time targets: the schema allows only a number above 0", () => {
    const path = fileURLToPath(new URL("../../templates/claude/gates.schema.json", import.meta.url));
    const schema = JSON.parse(readFileSync(path, "utf-8")) as {
      properties: { driverTargets: { properties: Record<string, Record<string, unknown>> } };
    };
    for (const field of FIELDS) {
      expect(schema.properties.driverTargets.properties[field]).toMatchObject({ type: "number", exclusiveMinimum: 0, default: 20 });
    }
  });

  it("time targets: valid values do not change the run --stats output", async () => {
    const set = project({ workMinPerTaskS: 1, workMinPerTaskM: 2, workMinPerTaskL: 3 });
    const unset = project();
    for (const json of [false, true]) expect(await stats(set, json)).toEqual(await stats(unset, json));
  });
});
