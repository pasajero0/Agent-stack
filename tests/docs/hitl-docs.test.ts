import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");
const skill = (): string => read("templates/claude/skills/drive/SKILL.md").replace(/\s+/g, " ");

describe("Q1 HITL marker", () => {
  it("Q1 AC-1: the skill holds the one-line run status form", () => {
    expect(skill()).toContain("<stage or quick> · <done>/<all> tasks · $<cost> · <step> · HITL: no");
  });

  it("Q1 AC-2: the skill holds the HITL: yes first-line form", () => {
    expect(skill()).toContain("**HITL: yes** — <one question the human can answer with a letter or yes/no>");
  });

  it("Q1 AC-3: the skill says nothing else tells whether the human is needed", () => {
    expect(skill()).toContain("Nothing else in a message says whether the human is needed");
  });

  it("Q1 AC-4: gate keys, commands, ids and glossary words stay in language.terms", () => {
    expect(skill()).toContain("language.terms");
  });

  it("Q1 AC-5: the glossary defines HITL", () => {
    const g = read("docs/GLOSSARY.md");
    expect(g).toContain("**HITL**");
    expect(g).toContain("human in the loop");
  });
});
