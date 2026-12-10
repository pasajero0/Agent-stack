/** ADR 0019: one frontmatter strip (stripFrontmatter) shared by loadAgent, loadSkillRules and loadWorker; tested through workerSection. */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { workerSection } from "../../src/run/engine/prompt-load.js";

/** The body a worker file with this text gives: the last line of its section. */
function bodyOf(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), "strip-fm-"));
  const file = join(dir, ".claude", "workers", "w.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  const section = workerSection(dir, "w.md", "T");
  expect(section.slice(0, 3)).toEqual(["", "T:", ""]);
  return section[3]!;
}

describe("stripFrontmatter", () => {
  it("fix-1: strips frontmatter with a BOM or CRLF, keeps a text without frontmatter, and gives empty for an empty text", () => {
    expect(bodyOf("---\nname: a\n---\nBODY\n")).toBe("BODY");
    expect(bodyOf("﻿---\nname: a\n---\nBODY")).toBe("BODY");
    expect(bodyOf("﻿BODY")).toBe("BODY");
    expect(bodyOf("---\r\nname: a\r\n---\r\nBODY\r\n")).toBe("BODY");
    expect(bodyOf("line1\n---\nline2\n")).toBe("line1\n---\nline2");
    expect(bodyOf("")).toBe("");
    expect(bodyOf("---\n---\n")).toBe("");
  });
});
