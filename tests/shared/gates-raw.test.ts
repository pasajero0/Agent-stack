/** The one raw read of `.claude/gates.json` in the runner. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readGatesRaw } from "../../src/shared/gates-raw.js";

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
