import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { GATES_SCHEMA_REF } from "../../src/claude/gates.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform(); // the warnings must not depend on the machine

const DEFAULTS = {
  maxTurns: 60,
  fuse: { calls: 40 },
  stepTimeoutMin: 30,
  checkTimeoutMin: 15,
  checkSilentMin: 0,
  quietTimeoutMin: 5,
  smallReviewLines: 120,
  attempts: 2,
  loadWarn: 20,
  maxLoad: 40,
  loadResume: 20,
  awakeAtGateMin: 20,
};

const dirs: string[] = [];
let project: string;

const gatesPath = (): string => join(project, ".claude", "gates.json");
const readGates = (): string => readFileSync(gatesPath(), "utf-8");
const writeGates = (g: unknown): string => {
  const text = JSON.stringify(g, null, 2) + "\n";
  writeFileSync(gatesPath(), text);
  return text;
};

beforeEach(async () => {
  project = mkdtempSync(join(tmpdir(), "q1-run-settings-"));
  dirs.push(project);
  vi.spyOn(process, "cwd").mockReturnValue(project);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await generateCommand();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("Q1: the run settings in gates.json", () => {
  it("v04 AC-101: generate writes every run setting with its default", () => {
    expect(JSON.parse(readGates()).run).toMatchObject(DEFAULTS);
  });

  it("v04 AC-101: update adds a missing run setting with its default and keeps every value already there", async () => {
    const gates = JSON.parse(readGates());
    const { quietTimeoutMin: _q, checkTimeoutMin: _c, ...rest } = gates.run;
    writeGates({ ...gates, run: { ...rest, maxTurns: 7, stepTimeoutMin: 12 } });
    await updateCommand();
    const run = JSON.parse(readGates()).run;
    expect(run).toMatchObject({ ...DEFAULTS, maxTurns: 7, stepTimeoutMin: 12 });
  });

  it("v04 AC-101: update adds the whole run block to a gates.json without one, and keeps the other keys", async () => {
    const { run: _run, ...rest } = JSON.parse(readGates());
    writeGates({ ...rest, myKey: { keep: [1] } });
    await updateCommand();
    const after = JSON.parse(readGates());
    expect(after.run).toEqual(DEFAULTS);
    expect(after.myKey).toEqual({ keep: [1] });
  });

  it("v04 AC-101: update run twice changes nothing the second time", async () => {
    const gates = JSON.parse(readGates());
    const { quietTimeoutMin: _q, ...rest } = gates.run;
    writeGates({ ...gates, run: rest });
    await updateCommand();
    const once = readGates();
    expect(JSON.parse(once).run.quietTimeoutMin).toBe(5);
    await updateCommand();
    expect(readGates()).toBe(once);
  });

  it("cycle1 AC-12: update adds run.attempts and never reviewSkip", async () => {
    const gates = JSON.parse(readGates());
    expect(gates.run).not.toHaveProperty("reviewSkip");
    const { attempts: _a, ...rest } = gates.run;
    writeGates({ ...gates, run: { ...rest, smallReviewLines: 80 } });
    await updateCommand();
    const run = JSON.parse(readGates()).run;
    expect(run.attempts).toBe(2);
    expect(run.smallReviewLines).toBe(80);
    expect(run).not.toHaveProperty("reviewSkip");
  });

  it("ADR 0015 D4: update moves run.quickReviewLines to run.smallReviewLines and keeps the value", async () => {
    const gates = JSON.parse(readGates());
    const { smallReviewLines: _s, ...rest } = gates.run;
    writeGates({ ...gates, run: { ...rest, quickReviewLines: 80 } });
    await updateCommand();
    const once = readGates();
    const run = JSON.parse(once).run;
    expect(run.smallReviewLines).toBe(80);
    expect(run).not.toHaveProperty("quickReviewLines");
    await updateCommand();
    expect(readGates()).toBe(once);
  });

  it("ADR 0015 D4: with both keys the value of run.smallReviewLines wins and the old key is removed", async () => {
    const gates = JSON.parse(readGates());
    writeGates({ ...gates, run: { ...gates.run, quickReviewLines: 80, smallReviewLines: 50 } });
    await updateCommand();
    const run = JSON.parse(readGates()).run;
    expect(run.smallReviewLines).toBe(50);
    expect(run).not.toHaveProperty("quickReviewLines");
  });

  it("v04 AC-101: a run value that is not an object is left as it is", async () => {
    const before = writeGates({ ...JSON.parse(readGates()), run: "fast" });
    await updateCommand();
    expect(readGates()).toBe(before);
  });
});

describe("F1: update adds the $schema line to gates.json", () => {
  it("F1: update adds $schema to an old gates.json as the first key and keeps every value", async () => {
    const { $schema: _s, ...old } = JSON.parse(readGates());
    writeGates({ ...old, mode: "autonomous", myKey: { keep: [1] } });
    await updateCommand();
    const after = JSON.parse(readGates());
    expect(Object.keys(after)[0]).toBe("$schema");
    expect(after.$schema).toBe(GATES_SCHEMA_REF);
    const { $schema: _a, ...rest } = after;
    expect(rest).toEqual({ ...old, mode: "autonomous", myKey: { keep: [1] } });
  });

  it("F1: update keeps an existing $schema value", async () => {
    const before = writeGates({ ...JSON.parse(readGates()), $schema: "../my/own.schema.json" });
    await updateCommand();
    expect(readGates()).toBe(before);
  });

  it("F1: update run twice changes nothing the second time", async () => {
    const { $schema: _s, ...old } = JSON.parse(readGates());
    writeGates(old);
    await updateCommand();
    const once = readGates();
    expect(JSON.parse(once).$schema).toBe(GATES_SCHEMA_REF);
    await updateCommand();
    expect(readGates()).toBe(once);
  });

  it("F1: a gates.json that is not an object gets no $schema", async () => {
    writeFileSync(gatesPath(), "[1]\n");
    await updateCommand();
    expect(readGates()).toBe("[1]\n");
  });
});
