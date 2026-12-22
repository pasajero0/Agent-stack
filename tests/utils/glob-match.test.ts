import { describe, expect, it } from "vitest";
import { globMatch } from "../../src/utils/glob-match.js";

describe("globMatch", () => {
  it("v04 AC-19: * matches / like bash case", () => {
    expect(globMatch("*.ts", "src/a/b.ts")).toBe(true);
    expect(globMatch("*.ts", "src/a/b.js")).toBe(false);
    expect(globMatch("src/*", "src/a/b.ts")).toBe(true);
  });
  it("v04 AC-19: supports ? and bracket classes, escapes dots", () => {
    expect(globMatch("a?.ts", "ab.ts")).toBe(true);
    expect(globMatch("[ab].ts", "c.ts")).toBe(false);
    expect(globMatch("a.ts", "axts")).toBe(false);
  });
});
