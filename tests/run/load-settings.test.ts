import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runSettingDefaults } from "../../src/claude/gates.js";
import { loadRunConfig } from "../../src/run/core/config/config.js";
import { limitPrompt } from "../../src/run/flows/gates/limit-card.js";
import { RunError } from "../../src/run/core/rules/errors.js";
import type { Routing } from "../../src/run/core/types/types.js";
import { readFileSync } from "node:fs";

const routingDefaults = (): Routing => JSON.parse(readFileSync(join(__dirname, "..", "..", "templates", "claude", "_routing.json"), "utf8")) as Routing;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function config(run: unknown): ReturnType<typeof loadRunConfig> {
  const d = mkdtempSync(join(tmpdir(), "load-settings-"));
  dirs.push(d);
  mkdirSync(join(d, ".claude"));
  writeFileSync(join(d, ".claude", "gates.json"), JSON.stringify({ run, commands: {}, routing: routingDefaults() }));
  return loadRunConfig(d);
}

describe("Q1 load guard: the settings", () => {
  it("Q1 load AC-6: run.loadWarn, run.maxLoad and run.loadResume default to 20, 40 and 20", () => {
    expect(config({})).toMatchObject({ loadWarn: 20, maxLoad: 40, loadResume: 20 });
    expect(runSettingDefaults()).toMatchObject({ loadWarn: 20, maxLoad: 40, loadResume: 20 });
  });

  it("Q1 load AC-6: gates.json values are read; a value that is not above 0 refuses the run", () => {
    expect(config({ loadWarn: 4, maxLoad: 8, loadResume: 3 })).toMatchObject({ loadWarn: 4, maxLoad: 8, loadResume: 3 });
    expect(() => config({ maxLoad: 0 })).toThrow(RunError);
    expect(() => config({ loadResume: "low" })).toThrow(/run\.loadResume/);
  });

  it("Q1 load AC-6: loadResume must be below maxLoad, and loadWarn must not be above maxLoad", () => {
    expect(() => config({ maxLoad: 10, loadResume: 10 })).toThrow(/loadResume .* below run\.maxLoad/);
    expect(() => config({ maxLoad: 10, loadResume: 5, loadWarn: 11 })).toThrow(/loadWarn .* not be above run\.maxLoad/);
    expect(config({ maxLoad: 10, loadResume: 5, loadWarn: 10 })).toMatchObject({ loadWarn: 10, maxLoad: 10, loadResume: 5 });
  });

  it("Q1 load AC-3: the limit card for load offers retry without an attempt, or cancel", () => {
    const p = limitPrompt("load", routingDefaults());
    expect(p.answers.map((a) => a.key)).toEqual(["r", "c"]);
    expect(p.answers[0]?.label).toContain("no attempt is counted");
  });
});
