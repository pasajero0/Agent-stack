import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("allow1 skill", () => {
  it("allow1 AC-13: the plan skill holds the allowed-verify rule and the list command", () => {
    const skill = read("templates/claude/skills/plan/SKILL.md");
    expect(skill).toContain(".claude/bin/allowed --list");
    expect(skill).toContain("allowed commands only");
    expect(skill).toContain("no `$`");
    expect(skill).toContain("no backslash");
  });
});
