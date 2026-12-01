import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const T = join(__dirname, "..", "..", "templates", "claude", "agents");
const flat = (s: string): string => readFileSync(join(T, s), "utf-8").replace(/\s+/g, " ");

const ITEMS = [
  "os.tmpdir()",
  "match a path only at a path start",
  "a test fakes `tar` fully",
  "macOS ignores `TMPDIR` without a template",
  "sed -i ''",
  "readlink -f",
  "/proc/<pid>/environ",
  "case-insensitive by default",
  "`bubblewrap` and `socat`",
];

describe("Q1: macOS and Linux differ checklist", () => {
  it("Q1: implementer.md has the checklist as a rule", () => {
    const t = flat("implementer.md");
    expect(t).toContain("macOS and Linux differ");
    for (const i of ITEMS) expect(t).toContain(i);
  });

  it("Q1: code-reviewer.md has the same checklist, a warning unless the code handles both", () => {
    const t = flat("code-reviewer.md");
    expect(t).toContain("macOS and Linux differ");
    expect(t).toContain("unless the code handles both");
    for (const i of ITEMS) expect(t).toContain(i);
  });
});
