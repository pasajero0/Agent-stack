import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { markReason } from "../../src/run/adapters/env/deprecated.js";

const ROOT = join(__dirname, "..", "..");
const flat = (...parts: string[]): string => readFileSync(join(ROOT, ...parts), "utf-8").replace(/\s+/g, " ");
const agent = flat("templates", "claude", "agents", "implementer.md");

describe("defect 130: the implementer renames a file without git mv", () => {
  it("defect 130: implementer.md says to write the full content at the new path and update every reference", () => {
    expect(agent).toContain("To rename or move a file");
    expect(agent).toContain("write the file at the new path with the full content");
    expect(agent).toContain("update every import and reference to the new path");
    expect(agent).toContain("never run `git mv`");
  });

  it("defect 130: implementer.md says to mark the old file, keep its content and leave no empty stub", () => {
    expect(agent).toContain("`@deprecated delete: renamed to <new path>`");
    expect(agent).toContain("keep its content");
    expect(agent).toContain("Never leave an empty stub");
  });

  it("defect 130: implementer.md says to name a renamed executable script in the report", () => {
    expect(agent).toContain("A renamed executable script loses its executable bit, because you cannot run `chmod`");
    expect(agent).toContain("name it in your report, so the human restores the bit");
  });

  it("defect 130: the rename marker as the rule writes it is one clean-deprecated reads", () => {
    const marker = /`(@deprecated delete: renamed to) <new path>`/.exec(agent)?.[1];
    expect(marker).toBeDefined();
    expect(markReason(`// ${marker} src/b.ts`)).toBe("renamed to src/b.ts");
    expect(markReason(`#!/bin/sh\n# ${marker} bin/b`)).toBe("renamed to bin/b");
  });

  it("defect 130: the glossary entry of the marker names the rename", () => {
    const glossary = flat("docs", "GLOSSARY.md");
    const entry = /\*\*Marked for deletion\*\*.*?(?=- \*\*)/.exec(glossary)?.[0];
    expect(entry).toContain("renamed to <new path>");
  });
});
