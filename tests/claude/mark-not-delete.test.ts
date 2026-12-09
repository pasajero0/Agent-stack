import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { markReason } from "../../src/run/deprecated.js";

const AGENT = join(__dirname, "..", "..", "templates", "claude", "agents", "implementer.md");
const text = readFileSync(AGENT, "utf-8").replace(/\s+/g, " ");

describe("defect 143: the implementer marks a file instead of deleting it", () => {
  it("defect 143: implementer.md says to mark the file, remove its imports, keep tests green and go on", () => {
    expect(text).toContain("Never delete a file");
    expect(text).toContain("`@deprecated delete: <reason>`");
    expect(text).toContain("first line");
    expect(text).toContain("remove every import or require of it");
    expect(text).toContain("keep the tests green and go on");
  });

  it("defect 143: implementer.md says a needed delete is never a reason for BLOCKED", () => {
    expect(text).toContain("Never report BLOCKED only because a file needs to be deleted");
  });

  it("defect 143: the marker as the rule writes it is one clean-deprecated reads, bare or as a comment", () => {
    const marker = /`(@deprecated delete:) <reason>`/.exec(text)?.[1];
    expect(marker).toBeDefined();
    for (const opener of ["", "// ", "# "]) expect(markReason(`${opener}${marker} unused`)).toBe("unused");
  });
});
