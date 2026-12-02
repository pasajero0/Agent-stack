import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("metrics2 drive skill", () => {
  it("metrics2 AC-3: step 3 tells the operator chat to add --by chat with --ground human or policy", () => {
    const skill = read("templates/claude/skills/drive/SKILL.md");
    const start = skill.indexOf("3. **Pass the answer**");
    const end = skill.indexOf("4. **On exit 1**");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const step = skill.slice(start, end);
    expect(step).toContain("--by chat --ground human");
    expect(step).toContain("--by chat --ground policy");
    expect(step).toContain("optional");
  });
});
