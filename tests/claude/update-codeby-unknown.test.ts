import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform();

const dirs: string[] = [];
let project: string;
let out: string[];

const ANSI = new RegExp(String.fromCharCode(27) + "\\[[0-9;]*m", "g");
const GATES = ".claude/gates.json";
const MISSING_LINE = "gates.json has no codeBy";

beforeEach(async () => {
  project = mkdtempSync(join(tmpdir(), "update-codeby-unknown-"));
  dirs.push(project);
  out = [];
  vi.spyOn(process, "cwd").mockReturnValue(project);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  await generateCommand();
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
    out.push(a.join(" ").replace(ANSI, ""));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const read = () => readFileSync(join(project, GATES), "utf-8");
const put = (s: string) => writeFileSync(join(project, GATES), s);
const unknownLines = () => out.filter((l) => l.includes("which the harness does not know"));
const missingLines = () => out.filter((l) => l.includes(MISSING_LINE));

function withCodeBy(value: unknown): string {
  const g = JSON.parse(read()) as Record<string, unknown>;
  g.codeBy = value;
  return JSON.stringify(g, null, 2) + "\n";
}

describe("update warns on an unknown codeBy", () => {
  it("a text value that is not known prints one line with the value, driver and both known values", async () => {
    put(withCodeBy("anyon"));
    const before = read();
    await updateCommand();
    const lines = unknownLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"anyon"');
    expect(lines[0]).toContain("read as driver");
    expect(lines[0]).toContain("driver, anyone");
    expect(missingLines()).toHaveLength(0);
    expect(read()).toBe(before);
  });

  it("a number, true and a list count as unknown, in a dry run too", async () => {
    for (const v of [5, true, ["driver"]]) {
      out.length = 0;
      put(withCodeBy(v));
      const before = read();
      await updateCommand({ dryRun: true });
      expect(unknownLines()).toHaveLength(1);
      expect(read()).toBe(before);
    }
  });

  it("a text value that is not known prints the line in a dry run", async () => {
    put(withCodeBy("Driver"));
    await updateCommand({ dryRun: true });
    expect(unknownLines()).toHaveLength(1);
  });

  it("driver and anyone print nothing new", async () => {
    for (const v of ["driver", "anyone"]) {
      out.length = 0;
      put(withCodeBy(v));
      await updateCommand({ dryRun: true });
      expect(unknownLines()).toHaveLength(0);
      expect(missingLines()).toHaveLength(0);
    }
  });

  it("null and empty keep their own line and print no unknown line", async () => {
    for (const v of [null, ""]) {
      out.length = 0;
      put(withCodeBy(v));
      await updateCommand({ dryRun: true });
      expect(missingLines()).toHaveLength(1);
      expect(unknownLines()).toHaveLength(0);
    }
  });

  it("a missing codeBy keeps its own line and prints no unknown line", async () => {
    const g = JSON.parse(read()) as Record<string, unknown>;
    delete g.codeBy;
    put(JSON.stringify(g, null, 2) + "\n");
    await updateCommand({ dryRun: true });
    expect(missingLines()).toHaveLength(1);
    expect(unknownLines()).toHaveLength(0);
  });

  it("invalid JSON or a non-object prints no unknown line", async () => {
    for (const s of ["{ not json", "[]", '"x"', "null"]) {
      out.length = 0;
      put(s);
      await updateCommand({ dryRun: true });
      expect(unknownLines()).toHaveLength(0);
    }
  });
});
