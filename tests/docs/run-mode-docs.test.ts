import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");
const flat = (s: string): string => s.replace(/\s+/g, " ");
const skill = (): string => flat(read("templates/claude/skills/drive/SKILL.md"));
const glossary = (): string => read("docs/GLOSSARY.md");

const entry = (name: string): string => {
  const g = glossary();
  const i = g.indexOf(`- **${name}**`);
  expect(i, `glossary entry ${name}`).toBeGreaterThan(-1);
  const rest = g.slice(i + 2);
  const next = rest.search(/\n- \*\*|\n## /);
  return flat(next < 0 ? rest : rest.slice(0, next));
};

const rule6 = (): string => {
  const s = skill();
  const i = s.indexOf("6. **");
  expect(i, "rule 6").toBeGreaterThan(-1);
  const end = s.indexOf("## The command", i);
  return s.slice(i, end < 0 ? undefined : end);
};

describe("checks1 run mode docs", () => {
  it("checks1 AC-6: rule 6 tells the operator to write the mode line before the first status line", () => {
    const r = rule6();
    expect(r).toContain("Run mode: human in the loop (docs/GLOSSARY.md → Run modes)");
    expect(r).toContain("Run mode: human on the loop (docs/GLOSSARY.md → Run modes)");
    expect(r).toContain("Before the first status line of the run");
    expect(r).toContain("The Owner picks the mode when they start /drive");
  });

  it("checks1 AC-6: rule 6 is apart from rule 5", () => {
    const s = skill();
    expect(s.indexOf("5. **Say in one fixed form")).toBeLessThan(s.indexOf("6. **"));
    expect(s.indexOf("6. **")).toBeLessThan(s.indexOf("## The command"));
  });

  it("checks1 AC-6: a mode switch in the middle of a run gets a new mode line", () => {
    const r = rule6();
    expect(r).toContain("Owner's words switch the mode in the middle of a run");
    expect(r).toContain("writes the new mode line before its next status line");
  });

  it("checks1 AC-6: the skill names both modes and neither autonomy word", () => {
    const s = skill().toLowerCase();
    expect(rule6()).toContain("human in the loop");
    expect(rule6()).toContain("human on the loop");
    expect(s).not.toContain("semi-autonomous");
    expect(s).not.toContain("fully autonomous");
  });

  it("checks1 AC-6: rule 2 has the sentence from Decisions", () => {
    expect(skill()).toContain(
      "In human on the loop, the Owner chose this mode at the start; the operator still never merges, pushes or opens a PR.",
    );
  });

  it("checks1 AC-6: the glossary has Owner and Run environment entries", () => {
    const g = glossary();
    expect(g).toContain("**Owner**");
    expect(g).toContain("**Run environment**");
  });

  it("checks1 AC-6: the glossary says the Owner where the role is the Owner's", () => {
    expect(flat(glossary())).toContain("Push and merge are always the Owner's.");
    const modes = entry("Run modes");
    expect(modes).toContain("the Owner sets the policy");
    expect(modes).toContain("even merge happens without the Owner");
    expect(entry("Emergency exit")).toContain("Only the Owner sets it");
  });

  it("checks1 AC-6: HITL and Gate keep the human; the operator chat line is unchanged", () => {
    expect(entry("HITL")).toContain("whether the human is needed");
    expect(entry("HITL")).not.toContain("Owner");
    expect(entry("Gate")).toContain("waits for the human");
    expect(entry("Gate")).not.toContain("Owner");
    expect(glossary()).toContain("The operator chat closes the gates.");
  });

  it("checks1 AC-8: the skill says the default is human in the loop", () => {
    const r = rule6();
    expect(r).toContain("human in the loop is the default");
    expect(r).toContain("If the Owner names no mode");
  });

  it("checks1 AC-8: the operator never switches mode on its own", () => {
    expect(rule6()).toContain("The operator never switches mode on its own");
  });
});
