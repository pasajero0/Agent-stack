import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");
const flat = (s: string): string => s.replace(/\s+/g, " ");
const glossary = (): string => read("docs/GLOSSARY.md");

const entry = (name: string): string => {
  const g = glossary();
  const i = g.indexOf(`- **${name}**`);
  expect(i, `glossary entry ${name}`).toBeGreaterThan(-1);
  const rest = g.slice(i + 2);
  const next = rest.search(/\n- \*\*|\n## /);
  return flat(next < 0 ? rest : rest.slice(0, next));
};

describe("checks1 run mode docs", () => {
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
    expect(entry("Emergency exit")).toContain("Only a human sets it");
  });

  it("checks1 AC-6: HITL and Gate keep the human; the operator chat line is unchanged", () => {
    expect(entry("HITL")).toContain("whether the human is needed");
    expect(entry("HITL")).not.toContain("Owner");
    expect(entry("Gate")).toContain("waits for the human");
    expect(entry("Gate")).not.toContain("Owner");
    expect(glossary()).toContain("The operator chat closes the gates.");
  });
});
