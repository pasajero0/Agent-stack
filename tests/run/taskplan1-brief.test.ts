import { describe, expect, it } from "vitest";
import { checkBrief, readBrief, renderBrief } from "../../src/run/core/rules/brief.js";
import { parsePlanOut } from "../../src/run/core/rules/schemas-parse.js";
import { MAX_BRIEF_FILES, MAX_BRIEF_GOAL } from "../../src/run/core/config/lists.js";
import { neverFails } from "../../src/run/adapters/run/plan-file.js";
import { roleSchemas, type Brief } from "../../src/run/core/rules/schemas.js";

const RUN = "r-20261211-120000";

const checks = { allowed: (): string | null => null, neverFails };

const brief = (over: Partial<Brief> = {}): Brief => ({
  goal: "Add the brief checks",
  tier: "M",
  complexity: "high",
  files: ["src/run/core/rules/brief.ts", "tests/run/taskplan1-brief.test.ts"],
  newThings: [{ kind: "constant", name: "MAX_BRIEF_FILES", folder: "src/run/core/config/", extends: "src/run/core/config/lists.ts" }],
  verify: "pnpm vitest run tests/run/taskplan1-brief.test.ts",
  ...over,
});

const thing = (over: Partial<Brief["newThings"][number]> = {}): Brief["newThings"][number] => ({
  kind: "other",
  name: "n",
  folder: "src/x/",
  extends: "none",
  ...over,
});

const problemsOf = (b: Brief): string => checkBrief(b, checks).join("\n");

describe("taskplan1 brief: checkBrief", () => {
  it("taskplan1 AC-7: a valid brief has no problems, with and without new things", () => {
    expect(checkBrief(brief(), checks)).toEqual([]);
    expect(checkBrief(brief({ newThings: [] }), checks)).toEqual([]);
  });

  it("taskplan1 AC-7: a field that is not one line is a problem", () => {
    expect(problemsOf(brief({ goal: "a\nb" }))).toMatch(/goal.*one line/);
    expect(problemsOf(brief({ verify: "pnpm test\r\nx" }))).toMatch(/verify.*one line/);
    expect(problemsOf(brief({ files: ["a.ts\nb.ts"] }))).toMatch(/files\[0\].*one line/);
    expect(problemsOf(brief({ newThings: [thing({ name: "a\nb" })] }))).toMatch(/newThings\[0\]\.name.*one line/);
  });

  it("taskplan1 AC-7: a backtick, |, < or > in a field is a problem", () => {
    for (const ch of ["`", "|", "<", ">"]) {
      expect(problemsOf(brief({ goal: `a ${ch} b` })), ch).toMatch(/goal/);
      expect(problemsOf(brief({ verify: `pnpm test ${ch} x` })), ch).toMatch(/verify/);
      expect(problemsOf(brief({ files: [`src/a${ch}.ts`] })), ch).toMatch(/files\[0\]/);
      expect(problemsOf(brief({ newThings: [thing({ name: `n${ch}` })] })), ch).toMatch(/newThings\[0\]\.name/);
      expect(problemsOf(brief({ newThings: [thing({ folder: `src/${ch}/` })] })), ch).toMatch(/newThings\[0\]\.folder/);
      expect(problemsOf(brief({ newThings: [thing({ extends: `L ${ch} M` })] })), ch).toMatch(/newThings\[0\]\.extends/);
    }
  });

  it("taskplan1 AC-7: an empty goal, verify, name, folder or extends is a problem", () => {
    expect(problemsOf(brief({ goal: " " }))).toMatch(/goal/);
    expect(problemsOf(brief({ verify: "" }))).toMatch(/verify/);
    expect(problemsOf(brief({ newThings: [thing({ name: "" })] }))).toMatch(/newThings\[0\]\.name/);
    expect(problemsOf(brief({ newThings: [thing({ folder: " " })] }))).toMatch(/newThings\[0\]\.folder/);
    expect(problemsOf(brief({ newThings: [thing({ extends: "" })] }))).toMatch(/newThings\[0\]\.extends/);
  });

  it("taskplan1 AC-7: a goal longer than the limit is a problem", () => {
    expect(checkBrief(brief({ goal: "g".repeat(MAX_BRIEF_GOAL) }), checks)).toEqual([]);
    expect(problemsOf(brief({ goal: "g".repeat(MAX_BRIEF_GOAL + 1) }))).toMatch(/goal/);
  });

  it("taskplan1 AC-7: a path named twice in files is a problem, also with a leading ./", () => {
    expect(problemsOf(brief({ files: ["src/a.ts", "src/a.ts"] }))).toMatch(/src\/a\.ts.*twice/);
    expect(problemsOf(brief({ files: ["src/a.ts", "./src/a.ts"] }))).toMatch(/src\/a\.ts.*twice/);
  });

  it("taskplan1 AC-7: files must have 1 to MAX_BRIEF_FILES entries", () => {
    const many = (n: number): string[] => Array.from({ length: n }, (_, i) => `src/f${i}.ts`);
    expect(checkBrief(brief({ files: many(MAX_BRIEF_FILES) }), checks)).toEqual([]);
    expect(problemsOf(brief({ files: many(MAX_BRIEF_FILES + 1) }))).toMatch(new RegExp(`files.*${MAX_BRIEF_FILES}`));
    expect(problemsOf(brief({ files: [] }))).toMatch(/files/);
  });

  it("taskplan1 AC-7: an absolute path, a .. segment, or a path under .git/ or .claude/ is a problem", () => {
    const bad = ["/etc/passwd", "~/x.ts", "src/../../x.ts", "..", ".git/config", ".claude/tmp/x.md", "./.claude/hooks/a.sh", ".Claude/x", ".git", ""];
    for (const p of bad) {
      expect(problemsOf(brief({ files: [p] })), p).toMatch(/files\[0\]/);
      expect(problemsOf(brief({ newThings: [thing({ folder: p === "" ? "/abs/" : p })] })), p).toMatch(/newThings\[0\]\.folder/);
    }
    const good = ["src/a.ts", "./src/a.ts", "docs/..x/a.md", "src/.claude-like/a.ts", "a.git/b"];
    for (const p of good) expect(checkBrief(brief({ files: [p] }), checks), p).toEqual([]);
  });

  it("taskplan1 AC-7: a verify the allow list refuses, or one that never fails, is a problem", () => {
    const refusing = { allowed: (cmd: string): string | null => (cmd.startsWith("curl") ? "not on the list: curl" : null), neverFails };
    expect(checkBrief(brief({ verify: "curl x" }), refusing).join("\n")).toMatch(/verify.*allow list.*not on the list: curl/);
    expect(checkBrief(brief(), refusing)).toEqual([]);
    expect(problemsOf(brief({ verify: "pnpm vitest run a.test.ts; true" }))).toMatch(/verify.*cannot fail.*; true/);
  });

  it("taskplan1 AC-7: every problem is listed, not only the first", () => {
    const p = checkBrief(brief({ goal: "", files: ["/a", "/a"], verify: "" }), checks);
    expect(p.length).toBeGreaterThanOrEqual(3);
  });
});

describe("taskplan1 brief: renderBrief and readBrief", () => {
  it("taskplan1 AC-6: renderBrief writes the Contract format", () => {
    expect(renderBrief(RUN, brief())).toBe(
      [
        `# Task brief ${RUN}`,
        "",
        "Goal: Add the brief checks",
        "Size: M · high",
        "Verify: `pnpm vitest run tests/run/taskplan1-brief.test.ts`",
        "",
        "## Files",
        "",
        "- `src/run/core/rules/brief.ts`",
        "- `tests/run/taskplan1-brief.test.ts`",
        "",
        "## New things",
        "",
        "| Kind | Name | Folder | Extends |",
        "| --- | --- | --- | --- |",
        "| constant | MAX_BRIEF_FILES | `src/run/core/config/` | src/run/core/config/lists.ts |",
        "",
      ].join("\n")
    );
  });

  it("taskplan1 AC-6: with no new thing the New things section holds the line none", () => {
    const text = renderBrief(RUN, brief({ newThings: [] }));
    expect(text.endsWith("## New things\n\nnone\n")).toBe(true);
    expect(text).not.toContain("| Kind |");
  });

  it("taskplan1 AC-7: a rendered brief reads back equal", () => {
    const cases = [
      brief(),
      brief({ newThings: [] }),
      brief({ goal: " spaced  goal ", newThings: [thing(), thing({ kind: "limit-reason", name: "fuse", extends: "LimitReason in src/run/core/types/types.ts" })] }),
      brief({ tier: "S", complexity: "low", files: ["./a.md"], verify: "test -f a.md && grep -q x a.md" }),
    ];
    for (const b of cases) expect(readBrief(renderBrief(RUN, b), RUN, checks)).toEqual({ ok: true, brief: b });
  });

  it("taskplan1 AC-7: readBrief reads a file with CRLF line ends", () => {
    const text = renderBrief(RUN, brief()).split("\n").join("\r\n");
    expect(readBrief(text, RUN, checks)).toEqual({ ok: true, brief: brief() });
  });

  it("taskplan1 AC-7: readBrief refuses a text that is not in the Contract format", () => {
    const good = renderBrief(RUN, brief());
    const bad = [
      "",
      good.replace(`# Task brief ${RUN}`, "# Task brief r-other"),
      good.replace("Size: M · high", "Size: X · high"),
      good.replace("Size: M · high", "Size: M · huge"),
      good.replace("Verify: `", "Verify: "),
      good.replace("## Files\n\n", "## Files\n"),
      good.replace("| constant |", "| thing |"),
      good.replace("| --- | --- | --- | --- |\n", ""),
      `${good}extra\n`,
    ];
    for (const t of bad) {
      const r = readBrief(t, RUN, checks);
      expect(r.ok, JSON.stringify(t.slice(0, 60))).toBe(false);
      if (!r.ok) expect(r.problems.length).toBeGreaterThan(0);
    }
  });

  it("taskplan1 AC-16: readBrief runs the AC-7 checks on a well-formed file", () => {
    const text = renderBrief(RUN, brief({ files: [".claude/tmp/x.md"] }));
    const r = readBrief(text, RUN, checks);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join("\n")).toMatch(/\.claude/);
    const refusing = { allowed: (): string | null => "refused", neverFails };
    expect(readBrief(renderBrief(RUN, brief()), RUN, refusing).ok).toBe(false);
  });
});

describe("taskplan1 brief: the plan schema", () => {
  const plan = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ summary: "s", tasks: [], needsHumanDecision: [], ...over });

  it("taskplan1 AC-7: task mode requires brief and an empty tasks", () => {
    expect(parsePlanOut(plan({ brief: brief() }), "task")).toEqual({ summary: "s", tasks: [], needsHumanDecision: [], brief: brief() });
    expect(parsePlanOut(plan(), "task")).toMatch(/brief/);
    expect(parsePlanOut(plan({ brief: brief(), tasks: [{ id: "t" }] }), "task")).toMatch(/tasks/);
  });

  it("taskplan1 AC-7: a brief that does not match the Contract is invalid output", () => {
    const { verify: _v, ...noVerify } = brief();
    const bad: unknown[] = [
      noVerify,
      { ...brief(), tier: "XL" },
      { ...brief(), complexity: "extreme" },
      { ...brief(), files: "a.ts" },
      { ...brief(), files: [1] },
      { ...brief(), newThings: [{ kind: "widget", name: "n", folder: "f", extends: "none" }] },
      { ...brief(), newThings: [{ kind: "gate", name: "n", folder: "f" }] },
      "brief",
    ];
    for (const b of bad) expect(typeof parsePlanOut(plan({ brief: b }), "task"), JSON.stringify(b)).toBe("string");
  });

  it("taskplan1 AC-7: the plan JSON schema has an optional brief with 1 to MAX_BRIEF_FILES files", () => {
    expect(roleSchemas.plan.required).not.toContain("brief");
    const b = roleSchemas.plan.properties["brief"] as { required: string[]; properties: { files: { minItems: number; maxItems: number } } };
    expect(b.required).toEqual(["goal", "tier", "complexity", "files", "newThings", "verify"]);
    expect([b.properties.files.minItems, b.properties.files.maxItems]).toEqual([1, MAX_BRIEF_FILES]);
  });

  it("taskplan1 AC-7: story and plan mode refuse a brief and keep today's plan output", () => {
    expect(parsePlanOut(plan({ brief: brief() }), "story")).toMatch(/brief/);
    expect(parsePlanOut(plan({ brief: brief() }), "plan")).toMatch(/brief/);
    expect(parsePlanOut(plan({ brief: brief() }))).toMatch(/brief/);
    expect(parsePlanOut(plan(), "story")).toEqual({ summary: "s", tasks: [], needsHumanDecision: [] });
  });
});
