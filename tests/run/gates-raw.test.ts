import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readGatesRaw } from "../../src/run/core/config/gates-raw.js";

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
    let expected = "";
    try {
      JSON.parse("{nope");
    } catch (e) {
      expected = (e as Error).message;
    }
    expect(expected.length).toBeGreaterThan(0);
    if (!r.ok) expect(r.why).toBe(expected);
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
    const readers = files.filter((f) => {
      // Comments and message texts that only mention gates.json are not reads: a path
      // string is one that ENDS with gates.json (join(".claude", "gates.json"), ".claude/gates.json").
      const text = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      return text.includes("readFileSync") && /["'`][^"'`\n]*gates\.json["'`]/.test(text);
    });
    const rel = readers.map((f) => f.slice(f.indexOf("src/run")));
    expect(rel.filter((f) => f !== "src/run/core/config/gates-raw.ts")).toEqual([]);
    expect(rel).toContain("src/run/core/config/gates-raw.ts");
  });
});
