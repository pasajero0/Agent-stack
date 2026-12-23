import { describe, expect, it } from "vitest";

const { leaksTemp } = (await import(new URL("../../scripts/arch/tests.mjs", import.meta.url).href)) as {
  leaksTemp: (src: string) => boolean;
};

describe("leaksTemp reads code, not comments", () => {
  it("a file that names mkdtempSync only in a line comment is not counted", () => {
    expect(leaksTemp("// uses mkdtempSync( in the fixtures\nconst a = 1;\n")).toBe(false);
  });

  it("a file that names mkdtempSync only in a block comment is not counted", () => {
    expect(leaksTemp("/* mkdtempSync(x) */\nconst a = 1;\n")).toBe(false);
  });

  it("a file that makes a folder and has rmSync only in a comment is counted", () => {
    const src = 'import { mkdtempSync } from "node:fs";\nconst d = mkdtempSync("x");\n// rmSync(d)\n/* rm(d) */\n';
    expect(leaksTemp(src)).toBe(true);
  });

  it("a file with a URL string before a real mkdtempSync call and no removal is counted", () => {
    const src = 'const u = "http://example.com/a/*";\nconst d = mkdtempSync("x");\n';
    expect(leaksTemp(src)).toBe(true);
  });

  it("a file that makes and removes a folder is not counted", () => {
    const src = 'const d = mkdtempSync("x");\nrmSync(d, { recursive: true });\n';
    expect(leaksTemp(src)).toBe(false);
  });
});
