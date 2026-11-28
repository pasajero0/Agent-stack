import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../../templates/claude/${p}`, import.meta.url), "utf8");

describe("grill1 templates", () => {
  it("grill1 AC-7: the hostile-input list lives only in the grill skill", () => {
    expect(read("skills/grill/SKILL.md")).toContain("path traversal");
    const rubric = read("agents/spec-reviewer.md");
    expect(rubric).not.toContain("path traversal");
    expect(rubric).toContain(".claude/skills/grill/SKILL.md");
    expect(read("_normative.md")).toMatch(/questions \(grill, clarify\)[^\n]*\.claude\/skills\/grill\/SKILL\.md/);
  });

  it("grill1 AC-8: the grill skill follows the Contract", () => {
    const s = read("skills/grill/SKILL.md");
    expect(s).toMatch(/^## Under the driver$/m);
    expect(s).toContain("at most 5");
    expect(s).toContain("at most 10");
    expect(s).not.toContain("the whole current frontier");
    const desc = s.match(/^description: (.*)$/m)![1];
    expect(desc).toContain("main and minor questions");
    expect(desc).not.toContain("until nothing is left open");
    expect(s.trimEnd().split("\n").length).toBeLessThanOrEqual(80);
    const driver = s.slice(s.search(/^## Under the driver$/m)).replace(/\s+/g, " ");
    for (const rule of ["gate:answers", "do not delegate", "`questions`", "`minor`", "`bigger`", "Size the work",
      "Propose a stage id", "0 to 5 main"]) expect(driver).toContain(rule);
    expect(s.replace(/\s+/g, " ")).toContain("until the user stops");
  });
});
