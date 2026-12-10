import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readGatesRaw } from "../../src/run/gates-raw.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "gates-raw-"));
  mkdirSync(join(dir, ".claude"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("readGatesRaw", () => {
  it("gates-raw: a missing file is not ok, with the path", () => {
    const r = readGatesRaw(dir);
    expect(r.ok).toBe(false);
    expect(r.path).toBe(join(dir, ".claude", "gates.json"));
    if (!r.ok) expect(r.why).toMatch(/ENOENT/);
  });

  it("gates-raw: bad JSON is not ok, with the parse message", () => {
    writeFileSync(join(dir, ".claude", "gates.json"), "{nope");
    const r = readGatesRaw(dir);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.why.length).toBeGreaterThan(0);
  });

  it("gates-raw: a good object is returned as parsed", () => {
    writeFileSync(join(dir, ".claude", "gates.json"), '{"a":1}');
    const r = readGatesRaw(dir);
    expect(r).toEqual({ ok: true, value: { a: 1 }, path: join(dir, ".claude", "gates.json") });
  });
});

describe("one read of gates.json in src/run", () => {
  it("gates-raw: only one file in src/run reads gates.json", () => {
    const files: string[] = [];
    const walk = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith(".ts")) files.push(p);
      }
    };
    walk(fileURLToPath(new URL("../../src/run", import.meta.url)));
    const readers = files.filter((f) => /join\([^)]*"gates\.json"/.test(readFileSync(f, "utf8")));
    expect(readers.map((f) => f.split("/").pop())).toEqual(["gates-raw.ts"]);
  });
});
