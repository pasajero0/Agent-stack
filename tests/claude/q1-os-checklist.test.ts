import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const T = join(__dirname, "..", "..", "templates", "claude");
const flat = (s: string): string => readFileSync(join(T, s), "utf-8").replace(/\s+/g, " ");

const SKILL = ".claude/skills/portability/SKILL.md";

// checks1 AC-5: the portability skill is the only place of the list. 'readlink -f' left the list.
const ITEMS = [
  "os.tmpdir()",
  "match a path only at a path start",
  "a test fakes `tar` fully",
  "macOS ignores `TMPDIR` without a template",
  "sed -i ''",
  "/proc/<pid>/environ",
  "case-insensitive by default",
  "`bubblewrap` and `socat`",
];

describe("Q1: macOS and Linux differ checklist", () => {
  it("Q1: implementer.md has the checklist as a rule", () => {
    const t = flat("agents/implementer.md");
    expect(t).toContain("macOS and Linux differ");
    expect(t).toContain(SKILL);
  });

  it("Q1: code-reviewer.md has the same checklist, a warning unless the code handles both", () => {
    const t = flat("agents/code-reviewer.md");
    expect(t).toContain("macOS and Linux differ");
    expect(t).toContain(SKILL);
    expect(t).toContain("unless the code handles both");
  });

  it("Q1: the portability skill holds every checklist item", () => {
    const t = flat("skills/portability/SKILL.md");
    for (const i of ITEMS) expect(t, i).toContain(i);
  });
});
