/** The keys of gates.json that the runner reads: the defaults and the refusals. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runSettingDefaults } from "../../src/claude/gates.js";
import { RunError } from "../../src/shared/errors.js";
import { loadRunnerConfig, type RunnerConfig } from "../../src/switchboard/run-config.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-runcfg-"));
  mkdirSync(join(dir, ".claude"), { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const writeGates = (g: unknown): void => writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify(g));

const config = (run: unknown): RunnerConfig => {
  writeGates({ run, commands: {} });
  return loadRunnerConfig(dir);
};

/** Loads the config and returns the RunError it throws; fails the test if it throws nothing else. */
function refusal(label: string): RunError {
  let err: unknown;
  try {
    loadRunnerConfig(dir);
  } catch (e) {
    err = e;
  }
  expect(err, label).toBeInstanceOf(RunError);
  if (!(err instanceof RunError)) throw new Error(`${label}: no RunError`);
  expect(err.exitCode, label).toBe(1);
  return err;
}

const READ: RunnerConfig = {
  maxTurns: 60,
  stepTimeoutMin: 30,
  checkTimeoutMin: 15,
  checkSilentMin: 0,
  quietTimeoutMin: 5,
  loadWarn: 20,
  maxLoad: 40,
  loadResume: 20,
  commands: { test: "", lint: "" },
  lintMatch: [],
  testGlobs: [],
  baseBranch: "main",
};

describe("loadRunnerConfig", () => {
  it("fills the run defaults when gates.json has no run key", () => {
    writeGates({ baseBranch: "main", commands: { test: "pnpm test", lint: "" }, lintMatch: ["*.ts"] });
    expect(loadRunnerConfig(dir)).toEqual({ ...READ, commands: { test: "pnpm test", lint: "" }, lintMatch: ["*.ts"] });
  });

  it("v04 AC-66: testGlobs comes from gates.json, empty when absent", () => {
    writeGates({ testGlobs: ["*.test.*", "tests/*"] });
    expect(loadRunnerConfig(dir).testGlobs).toEqual(["*.test.*", "tests/*"]);
    writeGates({});
    expect(loadRunnerConfig(dir).testGlobs).toEqual([]);
  });

  it("treats run: null as no run key", () => {
    writeGates({ run: null });
    expect(loadRunnerConfig(dir)).toEqual(READ);
  });

  it("fills defaults for every missing optional gates key", () => {
    writeGates({});
    expect(loadRunnerConfig(dir)).toEqual(READ);
  });

  it("takes run overrides and fractional timeouts", () => {
    writeGates({ run: { maxTurns: 10, stepTimeoutMin: 0.5, checkTimeoutMin: 0.25 } });
    expect(loadRunnerConfig(dir)).toMatchObject({ maxTurns: 10, stepTimeoutMin: 0.5, checkTimeoutMin: 0.25 });
  });

  it("refuses a non-integer or non-positive maxTurns", () => {
    for (const v of [0, -3, 2.5, "60", null, true]) {
      writeGates({ run: { maxTurns: v } });
      expect(refusal(`maxTurns=${JSON.stringify(v)}`).message).toContain("run.maxTurns");
    }
  });

  it("refuses a non-positive timeout", () => {
    for (const key of ["stepTimeoutMin", "checkTimeoutMin"]) {
      for (const v of [0, -0.5, "30", null]) {
        writeGates({ run: { [key]: v } });
        expect(refusal(`${key}=${JSON.stringify(v)}`).message).toContain(`run.${key}`);
      }
    }
  });

  it("refuses a present key of the wrong type and names it", () => {
    const cases: [unknown, string][] = [
      [{ commands: { test: 5 } }, "commands.test"],
      [{ commands: { lint: false } }, "commands.lint"],
      [{ commands: "pnpm test" }, "commands"],
      [{ lintMatch: "*.ts" }, "lintMatch"],
      [{ lintMatch: ["*.ts", 3] }, "lintMatch"],
      [{ baseBranch: [] }, "baseBranch"],
      [{ run: [] }, "run"],
      [{ run: "x" }, "run"],
    ];
    for (const [gates, key] of cases) {
      writeGates(gates);
      expect(refusal(JSON.stringify(gates)).message).toContain(key);
    }
  });

  it("refuses a missing or malformed gates.json with exit code 1", () => {
    refusal("missing");
    writeFileSync(join(dir, ".claude", "gates.json"), "{nope");
    refusal("malformed");
    writeGates([1, 2]);
    refusal("array");
  });
});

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
});

describe("Q1 silent: run.checkSilentMin", () => {
  const silent = (run: unknown): number => config(run).checkSilentMin;

  it("Q1 silent: the default is 0 (off), a number above 0 is accepted, a negative or non-number value refuses the run", () => {
    expect(silent({})).toBe(0);
    expect(runSettingDefaults().checkSilentMin).toBe(0);
    expect(silent({ checkSilentMin: 0 })).toBe(0);
    expect(silent({ checkSilentMin: 0.5 })).toBe(0.5);
    for (const v of [-1, "5", null]) expect(() => silent({ checkSilentMin: v })).toThrow(/run\.checkSilentMin/);
  });

  it("Q1 silent: the gates.json schema has the key with its default", () => {
    const schema = JSON.parse(readFileSync(join(__dirname, "..", "..", "templates", "claude", "gates.schema.json"), "utf8")) as {
      properties: { run: { properties: Record<string, unknown> } };
    };
    expect(schema.properties.run.properties["checkSilentMin"]).toMatchObject({
      type: "number",
      minimum: 0,
      default: 0,
      description: expect.stringContaining("--reporter=verbose"),
    });
  });
});

describe("Q1: run.quietTimeoutMin", () => {
  it("v04 AC-96: defaults to 5 and is read from gates.json, fractions included", () => {
    writeGates({});
    expect(loadRunnerConfig(dir).quietTimeoutMin).toBe(5);
    writeGates({ run: { quietTimeoutMin: 0.25 } });
    expect(loadRunnerConfig(dir).quietTimeoutMin).toBe(0.25);
  });

  it("v04 AC-96: a bad value is refused like stepTimeoutMin, with exit 1 and the key named", () => {
    for (const v of [0, -0.5, "5", null, true]) {
      writeGates({ run: { quietTimeoutMin: v } });
      expect(refusal(JSON.stringify(v)).message).toContain("run.quietTimeoutMin");
    }
  });
});

describe("G1: reading commands.generate", () => {
  const commandsOf = (commands: Record<string, unknown>): RunnerConfig["commands"] => {
    writeGates({ commands: { test: "true", lint: "", ...commands } });
    return loadRunnerConfig(dir).commands;
  };

  it("G1 AC-1: a missing key leaves commands without generate", () => {
    expect("generate" in commandsOf({})).toBe(false);
  });

  it("G1 AC-1: a list is read in order", () => {
    expect(commandsOf({ generate: ["pnpm codemap", "pnpm other"] }).generate).toEqual(["pnpm codemap", "pnpm other"]);
  });

  it("G1 AC-1: an entry that is not a string refuses the run", () => {
    expect(() => commandsOf({ generate: ["pnpm codemap", 3] })).toThrow(/commands\.generate must be an array of strings/);
  });
});
