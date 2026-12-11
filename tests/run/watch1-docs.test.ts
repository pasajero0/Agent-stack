import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// watch1 AC-20: the docs of the Contract's "Docs" part.

const read = (rel: string): string => readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), "utf8");

describe("watch1 docs", () => {
  it("watch1 AC-20: the top comment of process-group.ts names leftovers.ts", () => {
    const src = read("src/run/adapters/process/process-group.ts");
    const top = src.slice(0, src.indexOf("*/"));
    expect(top).toContain("leftovers.ts");
  });

  it("watch1 AC-20: CODEMAP.md names leftovers.ts", () => {
    expect(read("CODEMAP.md")).toContain("leftovers.ts");
  });

  it("watch1 AC-20: GLOSSARY.md holds Own process set", () => {
    expect(read("docs/GLOSSARY.md")).toContain("**Own process set**");
  });

  it("watch1 AC-20: README.md holds 2-second gap", () => {
    expect(read("README.md")).toContain("2-second gap");
  });

  it("watch1 AC-20: the 0.6.0 section of CHANGELOG.md holds Cleanup is off", () => {
    const text = read("CHANGELOG.md");
    const start = text.indexOf("## 0.6.0 — ");
    expect(start).toBeGreaterThanOrEqual(0);
    const next = text.indexOf("\n## ", start + 1);
    const section = text.slice(start, next === -1 ? undefined : next);
    expect(section).toContain("Cleanup is off");
  });

  it("watch1 AC-20: defects.md has row 63 with child-processes-outlive-call and watch1", () => {
    const row = read("docs/defects.md")
      .split("\n")
      .find((l) => l.startsWith("| 63 |"));
    expect(row).toBeDefined();
    expect(row).toContain("child-processes-outlive-call");
    expect(row).toContain("watch1");
  });

  it("watch1 AC-20: stop1 SPEC.md has a Changes entry naming watch1", () => {
    const text = read("docs/specs/stop1/SPEC.md");
    const at = text.indexOf("\n## Changes");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(text.slice(at)).toContain("watch1");
  });
});
