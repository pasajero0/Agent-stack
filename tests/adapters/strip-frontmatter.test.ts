/** One frontmatter strip (stripFrontmatter) shared by loadAgent and loadSkillRules; tested through loadAgent. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadAgent } from "../../src/adapters/prompts/prompt-load.js";

/** The body an agent file with this text gives. */
function bodyOf(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), "strip-fm-"));
  const file = join(dir, ".claude", "agents", "a.md");
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    return loadAgent(dir, "a");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("stripFrontmatter", () => {
  it("fix-1: strips frontmatter with a BOM or CRLF, keeps a text without frontmatter, and stops on an empty body", () => {
    expect(bodyOf("---\nname: a\n---\nBODY\n")).toBe("BODY");
    expect(bodyOf("﻿---\nname: a\n---\nBODY")).toBe("BODY");
    expect(bodyOf("﻿BODY")).toBe("BODY");
    expect(bodyOf("---\r\nname: a\r\n---\r\nBODY\r\n")).toBe("BODY");
    expect(bodyOf("line1\n---\nline2\n")).toBe("line1\n---\nline2");
    expect(() => bodyOf("")).toThrow(/no rules/);
    expect(() => bodyOf("---\n---\n")).toThrow(/no rules/);
  });
});
