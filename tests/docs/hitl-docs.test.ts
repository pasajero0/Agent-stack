import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("Q1 HITL marker", () => {
  it("Q1 AC-5: the glossary defines HITL", () => {
    const g = read("docs/GLOSSARY.md");
    expect(g).toContain("**HITL**");
    expect(g).toContain("human in the loop");
  });
});
