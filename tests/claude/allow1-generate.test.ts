import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform();

const dirs: string[] = [];
let project: string;
let printed: string[];

const gatesPath = (): string => join(project, ".claude", "gates.json");
const readGates = (): Record<string, unknown> => JSON.parse(readFileSync(gatesPath(), "utf-8")) as Record<string, unknown>;
const hasSetting = (gates: Record<string, unknown>): boolean =>
  gates.run !== undefined && "allowedCommands" in (gates.run as object);

function capture(): void {
  printed = [];
  const grab = (...a: unknown[]): void => {
    printed.push(a.join(" "));
  };
  vi.spyOn(console, "log").mockImplementation(grab);
  vi.spyOn(console, "error").mockImplementation(grab);
  vi.spyOn(console, "warn").mockImplementation(grab);
}

/** A PATH folder holding only bash, env and dirname: `allowed` can start but finds no jq. */
function pathWithoutJq(): string {
  const bin = mkdtempSync(join(tmpdir(), "allow1-nojq-"));
  dirs.push(bin);
  for (const tool of ["bash", "env", "dirname"]) {
    const found = execFileSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf-8" }).trim();
    symlinkSync(found, join(bin, tool));
  }
  return bin;
}

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "allow1-generate-"));
  dirs.push(project);
  vi.spyOn(process, "cwd").mockReturnValue(project);
  capture();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("allow1: generate writes the default", () => {
  it("allow1 AC-4: generate writes allowed --list as run.allowedCommands", async () => {
    await generateCommand();
    const run = readGates().run as { allowedCommands: string[] };
    const expected = execFileSync(join(project, ".claude", "bin", "allowed"), ["--list"], { encoding: "utf-8" })
      .split("\n")
      .filter((l) => l !== "");
    expect(Array.isArray(run.allowedCommands)).toBe(true);
    expect(run.allowedCommands).toContain("test");
    expect(run.allowedCommands).toEqual(expected);
  });

  it("allow1 AC-4: bin/allowed is deployed and executable", async () => {
    await generateCommand();
    expect(statSync(join(project, ".claude", "bin", "allowed")).mode & 0o111).not.toBe(0);
  });

  it("allow1 AC-4: generate with jq missing writes no setting and prints one warning", async () => {
    await generateCommand({ env: { PATH: pathWithoutJq() } });
    expect(hasSetting(readGates())).toBe(false);
    expect(printed.filter((l) => l.includes("run.allowedCommands"))).toHaveLength(1);
  });

  it("allow1 AC-4: update on an old gates.json does not add the setting", async () => {
    await generateCommand();
    const gates = readGates();
    delete gates.run;
    writeFileSync(gatesPath(), JSON.stringify(gates, null, 2) + "\n");
    capture();
    await updateCommand();
    expect(hasSetting(readGates())).toBe(false);
  });
});
