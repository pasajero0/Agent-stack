import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const repo = fileURLToPath(new URL("../..", import.meta.url));
// A virtual file under src/ that the suppressions file does not list.
const filePath = join(repo, "src", "__lint_metrics_probe__.ts");

async function ruleIds(code: string): Promise<string[]> {
  const eslint = new ESLint({
    cwd: repo,
    overrideConfigFile: join(repo, "eslint.config.mjs"),
    suppressionsLocation: join(repo, "eslint-suppressions.json"),
  });
  const [result] = await eslint.lintText(code, { filePath });
  // A probe that did not parse must not pass a test.
  expect(result.messages.filter((m) => m.fatal)).toEqual([]);
  return result.messages.map((m) => String(m.ruleId));
}

const lines = (n: number, f: (i: number) => string): string => Array.from({ length: n }, (_, i) => f(i)).join("\n");

// A function with `n - 1` if statements has cyclomatic complexity n.
function withComplexity(n: number): string {
  const body = Array.from({ length: n - 1 }, (_, i) => `  if (x === ${i}) return ${i};`).join("\n");
  return `export function f(x: number): number {\n${body}\n  return -1;\n}\n`;
}

describe("lint metrics (eslint.config.mjs)", () => {
  it("lint-metrics: complexity 11 reports the complexity rule", async () => {
    expect(await ruleIds(withComplexity(11))).toContain("complexity");
  });

  it("lint-metrics: complexity 10 reports no complexity error", async () => {
    const ids = await ruleIds(withComplexity(10));
    expect(ids).not.toContain("complexity");
    expect(ids).toEqual([]);
  });

  it("lint-metrics: an inline comment cannot switch the complexity rule off", async () => {
    expect(await ruleIds(`/* eslint complexity: "off" */\n${withComplexity(11)}`)).toContain("complexity");
  });

  it("lint-metrics: cognitive complexity 16 reports sonarjs/cognitive-complexity", async () => {
    const code = `export function f(x: number): number {\n${lines(16, (i) => `  if (x === ${i}) return ${i};`)}\n  return -1;\n}\n`;
    expect(await ruleIds(code)).toContain("sonarjs/cognitive-complexity");
  });

  it("lint-metrics: 5 parameters report max-params", async () => {
    expect(await ruleIds("export function f(a: number, b: number, c: number, d: number, e: number): number {\n  return a + b + c + d + e;\n}\n")).toContain("max-params");
  });

  it("lint-metrics: a 61-line function reports max-lines-per-function", async () => {
    const code = `export function f(): number {\n  let x = 0;\n${lines(60, (i) => `  x += ${i};`)}\n  return x;\n}\n`;
    expect(await ruleIds(code)).toContain("max-lines-per-function");
  });

  it("lint-metrics: callbacks nested 4 deep report max-nested-callbacks", async () => {
    const code = "export const f = (a: () => void): void => {\n  a(); [1].map(() => [2].map(() => [3].map(() => [4].map(() => 5))));\n};\n";
    expect(await ruleIds(code)).toContain("max-nested-callbacks");
  });

  it("lint-metrics: a 401-line file reports max-lines", async () => {
    expect(await ruleIds(lines(401, (i) => `export const v${i} = ${i};`) + "\n")).toContain("max-lines");
  });

  it("lint-metrics: nesting depth 5 reports max-depth", async () => {
    const code = `export function g(a: boolean): number {
  if (a) { if (a) { if (a) { if (a) { if (a) { return 1; } } } } }
  return 0;
}
`;
    expect(await ruleIds(code)).toContain("max-depth");
  });
});
