import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { isAgentStackProject } from "../../src/claude/own-project.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform();

const PLAIN = ["agent-stack accept * --popup", "agent-stack resume * --popup"];
const OWN = ["node bin/cli.mjs accept * --popup", "node bin/cli.mjs resume * --popup"];
const COLOUR = new RegExp("\\u001b\\[[0-9;]*m", "g");
const KEPT = "  kept your setting in settings.json — ";

const dirs: string[] = [];
let project: string;
let printed: string[];

const path = (rel: string): string => join(project, ".claude", rel);
const read = (rel: string): string => readFileSync(path(rel), "utf-8");
const readJson = (rel: string): Record<string, unknown> => JSON.parse(read(rel)) as Record<string, unknown>;
const sandbox = (): Record<string, unknown> => readJson("settings.json").sandbox as Record<string, unknown>;

function capture(): void {
  printed = [];
  const grab = (...a: unknown[]): void => {
    printed.push(a.map(String).join(" ").replace(COLOUR, ""));
  };
  vi.spyOn(console, "log").mockImplementation(grab);
  vi.spyOn(console, "error").mockImplementation(grab);
  vi.spyOn(console, "warn").mockImplementation(grab);
}
const kept = (): string[] => printed.filter((l) => l.startsWith(KEPT)).map((l) => l.slice(KEPT.length));
const warnings = (): string[] => printed.filter((l) => l.startsWith("⚠ ")).map((l) => l.slice(2));

function setUserExcluded(value: unknown): void {
  const s = readJson("settings.json");
  (s.sandbox as Record<string, unknown>).excludedCommands = value;
  writeFileSync(path("settings.json"), JSON.stringify(s, null, 2) + "\n");
}

async function start(pkg?: unknown): Promise<void> {
  project = mkdtempSync(join(tmpdir(), "approve1-excluded-"));
  dirs.push(project);
  if (pkg !== undefined) writeFileSync(join(project, "package.json"), JSON.stringify(pkg));
  vi.spyOn(process, "cwd").mockReturnValue(project);
  capture();
  await generateCommand();
  capture();
}

beforeEach(() => {
  vi.spyOn(process, "exit").mockImplementation((code?: string | number | null) => {
    throw new Error(`process.exit(${String(code)})`);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("approve1: excludedCommands written", () => {
  it("approve1 AC-5: generate without package.json writes the two agent-stack entries as the last key", async () => {
    await start();
    const keys = Object.keys(sandbox());
    expect(keys[keys.length - 1]).toBe("excludedCommands");
    expect(sandbox().excludedCommands).toEqual(PLAIN);
  });

  it("approve1 AC-5: generate and update in agent-stack's own project write the node bin/cli.mjs entries", async () => {
    for (const name of ["@pasajero_0/agent-stack", "agent-stack"]) {
      await start({ name });
      expect(sandbox().excludedCommands).toEqual(OWN);
      await updateCommand();
      expect(sandbox().excludedCommands).toEqual(OWN);
    }
  });

  it("approve1 AC-5: update writes the two agent-stack entries in another project", async () => {
    await start({ name: "other" });
    await updateCommand();
    expect(sandbox().excludedCommands).toEqual(PLAIN);
  });

  it("approve1 AC-5: user entries follow the harness entries, each once, one line for docker", async () => {
    await start();
    setUserExcluded(["docker", "agent-stack accept * --popup"]);
    await updateCommand();
    expect(sandbox().excludedCommands).toEqual([...PLAIN, "docker"]);
    expect(kept().filter((l) => l.startsWith("sandbox.excludedCommands"))).toEqual(["sandbox.excludedCommands: docker"]);
    const first = read("settings.json");
    await updateCommand();
    expect(read("settings.json")).toBe(first);
  });

  it("approve1 AC-5: the manifest does not record excludedCommands", async () => {
    await start();
    expect(read(".harness.json")).not.toContain("excludedCommands");
  });

  it("approve1 AC-5: isAgentStackProject is false for a broken package.json", async () => {
    await start();
    writeFileSync(join(project, "package.json"), "{ broken");
    expect(isAgentStackProject(project)).toBe(false);
  });
});

describe("approve1: excludedCommands merge, wrong type", () => {
  it("approve1 AC-14: a value that is not a list gives the two entries and one replaced line", async () => {
    await start();
    for (const value of ["x", null, {}, 42]) {
      setUserExcluded(value);
      capture();
      await updateCommand();
      expect(sandbox().excludedCommands).toEqual(PLAIN);
      expect(warnings()).toEqual(["replaced sandbox.excludedCommands in .claude/settings.json: it was not a list"]);
    }
  });

  it("approve1 AC-14: a non-string entry stays after the harness entries and is reported as JSON", async () => {
    await start();
    setUserExcluded(["docker", 7, { a: 1 }]);
    await updateCommand();
    expect(sandbox().excludedCommands).toEqual([...PLAIN, "docker", 7, { a: 1 }]);
    expect(kept().filter((l) => l.startsWith("sandbox.excludedCommands"))).toEqual([
      "sandbox.excludedCommands: docker",
      "sandbox.excludedCommands: 7",
      'sandbox.excludedCommands: {"a":1}',
    ]);
  });
});
