import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform(); // the warnings must not depend on the machine

const SHIPPED = join(__dirname, "..", "..", "templates", "claude");
const ROUTING = JSON.parse(readFileSync(join(SHIPPED, "_routing.json"), "utf-8")) as Record<string, unknown>;

const DRIVER_RUN_KEYS = ["fuse", "attempts", "reviewSkip", "smallReviewLines", "quickReviewLines", "awakeAtGateMin"];

/** The run settings of the runner, with their values of 0.7.2. */
const RUN = {
  maxTurns: 60,
  stepTimeoutMin: 30,
  checkTimeoutMin: 15,
  checkSilentMin: 0,
  quietTimeoutMin: 5,
  loadWarn: 20,
  maxLoad: 40,
  loadResume: 20,
};

interface Schema {
  properties: Record<string, { properties?: Record<string, { default?: unknown }>; default?: unknown; enum?: string[] }>;
}

const dirs: string[] = [];
let project: string;
let printed: string[];

const gatesPath = (): string => join(project, ".claude", "gates.json");
const generated = (): Record<string, unknown> => JSON.parse(readFileSync(gatesPath(), "utf-8")) as Record<string, unknown>;
const deployedSchema = (): Schema => JSON.parse(readFileSync(join(project, ".claude", "gates.schema.json"), "utf-8")) as Schema;

beforeEach(async () => {
  project = mkdtempSync(join(tmpdir(), "driverout1-gates-keys-"));
  dirs.push(project);
  printed = [];
  const grab = (...a: unknown[]): void => {
    printed.push(a.join(" "));
  };
  vi.spyOn(process, "cwd").mockReturnValue(project);
  vi.spyOn(console, "log").mockImplementation(grab);
  vi.spyOn(console, "error").mockImplementation(grab);
  vi.spyOn(console, "warn").mockImplementation(grab);
  await generateCommand();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("driverout1: the gates config without driver keys", () => {
  it("driverout1 AC-7: generate writes no driver key and the schema describes none", () => {
    const gates = generated();
    const schema = deployedSchema();
    expect(gates).not.toHaveProperty("driverTargets");
    expect(schema.properties).not.toHaveProperty("driverTargets");
    for (const k of DRIVER_RUN_KEYS) {
      expect(gates.run, k).not.toHaveProperty(k);
      expect(schema.properties.run!.properties, k).not.toHaveProperty(k);
    }
  });

  it("driverout1 AC-7: the keys of S1, routing and codeBy have the values of 0.7.2", () => {
    const gates = generated();
    const { allowedCommands: _allowed, ...run } = gates.run as Record<string, unknown>;
    expect(run).toEqual(RUN);
    expect(gates.routing).toEqual(ROUTING);
    expect(gates.codeBy).toBe("driver");
    const schema = deployedSchema();
    for (const [k, v] of Object.entries(RUN)) expect(schema.properties.run!.properties![k]!.default, k).toBe(v);
    expect(schema.properties.codeBy!.enum).toEqual(["driver", "anyone"]);
    expect(schema.properties.codeBy!.default).toBe("driver");
  });

  it("driverout1 AC-10: update keeps each driver key with a bad value byte for byte, prints no line about it and exits 0", async () => {
    // Odd spacing, a comment-like string and a key order that is not the generator's: any rewrite of the file shows.
    const run = Object.entries(RUN).map(([k, v]) => `"${k}":   ${v}`);
    const before = [
      "{",
      '\t"driverTargets" :5,',
      '  "note": "// not a comment /* nor this */",',
      `      "run": {"attempts":0,  "fuse" : "x", "reviewSkip": 5, "smallReviewLines": "x",`,
      `   "quickReviewLines": null, "awakeAtGateMin": -1, ${run.join(",\n")} },`,
      ` "routing":${JSON.stringify(ROUTING)},`,
      ' "codeBy":"driver",',
      '  "$schema":     "./gates.schema.json"',
      "}",
    ].join("\n");
    writeFileSync(gatesPath(), before);
    printed.length = 0;
    const exit = vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`exit ${String(code)}`);
    });
    const codeBefore = process.exitCode;

    await updateCommand();

    expect(readFileSync(gatesPath(), "utf-8")).toBe(before);
    for (const k of [...DRIVER_RUN_KEYS, "driverTargets"]) expect(printed.join("\n"), k).not.toContain(k);
    expect(exit).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(codeBefore);
  });
});
