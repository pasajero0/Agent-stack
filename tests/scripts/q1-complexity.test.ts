// @deprecated delete: tests the old complexity script scripts/complexity.mjs, replaced by ESLint (tests/arch/lint-metrics.test.ts)
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs script without types
import { analyze, main } from "../../scripts/complexity.mjs";

const dir = mkdtempSync(join(tmpdir(), "complexity-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const status = main(args, (l: string) => out.push(l), (l: string) => err.push(l)) as number;
  return { status, out, err };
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
    expect(r.out).toEqual(["1"]);
  });

  it("Q1 AC-2: a function of exactly 10 is not counted; default function is 1", () => {
    const f = fixture("ten.ts", `function ten(a: number) {\n${"  if (a) {}\n".repeat(9)}}\n`);
    expect(run(f).out).toEqual(["0"]);
  });

  it("Q1 AC-3: --report lists file, line, name, complexity, then count, median, max", () => {
    const busy = fixture("busy2.ts", BUSY);
    const simple = fixture("simple2.ts", SIMPLE);
    const r = run("--report", busy, simple);
    expect(r.status).toBe(0);
    expect(r.out[0]).toBe(`${busy}:1 busy 11`);
    expect(r.out[1]).toBe(`${simple}:1 simple 1`);
    expect(r.out[2]).toBe("functions 2, cyclomatic complexity median 6, max 11");
  });

  it("Q1 AC-4: a nested function is counted on its own, not in the outer one", () => {
    const f = fixture("nested.ts", `function outer(a: number) {\n  const inner = () => { if (a) {} };\n  return inner;\n}\n`);
    const { out } = run("--report", f);
    expect(out).toContain(`${f}:1 outer 1`);
    expect(out).toContain(`${f}:2 inner 2`);
  });

  it("Q1 AC-5: --report shows at most 10 functions", () => {
    const src = Array.from({ length: 12 }, (_, i) => `function f${i}() {}`).join("\n");
    const r = run("--report", fixture("many.ts", src));
    expect(r.out).toHaveLength(11);
    expect(r.out[10]).toContain("functions 12, cyclomatic complexity median 1, max 1");
  });

  it("Q1 AC-6: an unreadable file exits 2", () => {
    const r = run(join(dir, "missing.ts"));
    expect(r.status).toBe(2);
    expect(r.err.join("\n")).toContain("cannot read");
    expect(r.out).toEqual([]);
  });

  it("F1 AC-1: analyze counts the logical assignment operators", () => {
    const text = "function f(a: number | null, b: number) {\n  a &&= b;\n  a ||= b;\n  a ??= b;\n}\n";
    const [fn] = analyze("x.ts", text);
    expect(fn).toMatchObject({ name: "f", line: 1, complexity: 4 });
  });

  it("F1 AC-2: the report names the measure cyclomatic complexity", () => {
    const f = fixture("named.ts", SIMPLE);
    expect(run("--report", f).out.join("\n")).toContain("cyclomatic complexity");
  });
});
