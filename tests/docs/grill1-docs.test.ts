import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("grill1 docs", () => {
  it("grill1 AC-23: CHANGELOG, README and the /drive skill name the minor questions", () => {
    const changelog = read("CHANGELOG.md");
    const start = changelog.indexOf("## 0.6.0 — unreleased");
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = changelog.slice(start + 5);
    const next = rest.indexOf("\n## ");
    const section = next === -1 ? rest : rest.slice(0, next);
    expect(section).toContain("minor");
    expect(section).toContain("## Under the driver");
    expect(read("README.md")).not.toContain("the skill file itself is not loaded");
    expect(read("templates/claude/skills/drive/SKILL.md")).toContain("m<n>");
  });
});
