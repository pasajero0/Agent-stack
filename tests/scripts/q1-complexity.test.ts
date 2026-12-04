import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "complexity-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(...args: string[]) {
  return spawnSync(process.execPath, ["scripts/complexity.mjs", ...args], { encoding: "utf8", timeout: 20_000 });
}
function fixture(name: string, text: string): string {
  const f = join(dir, name);
  writeFileSync(f, text);
  return f;
}

// 1 + if + for + while + case + case + catch + ?: + && + || + ?? = 11
const BUSY = `export function busy(a: number, b?: number): number {
  if (a) {}
  for (let i = 0; i < a; i++) {}
  while (a) { a--; }
  switch (a) { case 1: break; case 2: break; default: break; }
  try { a++; } catch { a--; }
  const x = a ? 1 : 2;
  return (a && b) || (b ?? x);
}
`;
const SIMPLE = `export const simple = (a: number): number => a + 1;
`;

describe("complexity script", () => {
  it("Q1 AC-1: default prints the count of functions over 10", () => {
    const busy = fixture("busy.ts", BUSY);
    const simple = fixture("simple.ts", SIMPLE);
    const r = run(busy, simple);
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("1");
  });

  it("Q1 AC-2: a function of exactly 10 is not counted; default function is 1", () => {
    const f = fixture("ten.ts", `function ten(a: number) {\n${"  if (a) {}\n".repeat(9)}}\n`);
    expect(run(f).stdout.trim()).toBe("0");
  });

  it("Q1 AC-3: --report lists file, line, name, complexity, then count, median, max", () => {
    const busy = fixture("busy2.ts", BUSY);
    const simple = fixture("simple2.ts", SIMPLE);
    const r = run("--report", busy, simple);
    expect(r.status).toBe(0);
    const lines = r.stdout.trim().split(/\r?\n/);
    expect(lines[0]).toBe(`${busy}:1 busy 11`);
    expect(lines[1]).toBe(`${simple}:1 simple 1`);
    expect(lines[2]).toBe("functions 2, median 6, max 11");
  });

  it("Q1 AC-4: a nested function is counted on its own, not in the outer one", () => {
    const f = fixture("nested.ts", `function outer(a: number) {\n  const inner = () => { if (a) {} };\n  return inner;\n}\n`);
    const lines = run("--report", f).stdout.trim().split(/\r?\n/);
    expect(lines).toContain(`${f}:1 outer 1`);
    expect(lines).toContain(`${f}:2 inner 2`);
  });

  it("Q1 AC-5: --report shows at most 10 functions", () => {
    const src = Array.from({ length: 12 }, (_, i) => `function f${i}() {}`).join("\n");
    const r = run("--report", fixture("many.ts", src));
    expect(r.stdout.trim().split(/\r?\n/)).toHaveLength(11);
    expect(r.stdout).toContain("functions 12, median 1, max 1");
  });

  it("Q1 AC-6: an unreadable file exits 2", () => {
    const r = run(join(dir, "missing.ts"));
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("cannot read");
  });
});
