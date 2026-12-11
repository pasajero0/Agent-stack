/**
 * grill1: the clarify prompt takes its rules from the project's grill skill (`loadSkillRules`), and a missing or
 * old skill stops the run before the call. Spec: docs/specs/grill1/SPEC.md, AC-1, AC-2, AC-11.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { clarifyPrompt } from "../../src/run/adapters/prompts/prompts.js";
import { makeFakeExecutable, repo, text } from "./engine-fixture.js";
import { scout, TASK_DESC } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

function grillProject(body: string | null): string {
  const dir = mkdtempSync(join(tmpdir(), "grill1-clarify-"));
  if (body !== null) {
    mkdirSync(join(dir, ".claude", "skills", "grill"), { recursive: true });
    writeFileSync(join(dir, ".claude", "skills", "grill", "SKILL.md"), body);
  }
  return dir;
}

const GOOD = "---\nname: grill\ndescription: d\n---\n\nRULES-MARK for $ARGUMENTS\n\n## Under the driver\n\nmore\n";
const count = (t: string, s: string): number => t.split(s).length - 1;

describe("grill1 clarify prompt", () => {
  it("grill1 AC-1: the prompt holds the grill body once, without the frontmatter, with the args filled", () => {
    const t = clarifyPrompt(grillProject(GOOD), { description: "DESC", used: ["A1"] });
    expect(count(t, "RULES-MARK for the task described below")).toBe(1);
    expect(count(t, "## Under the driver")).toBe(1);
    expect(t).not.toContain("description: d");
    expect(t).not.toContain("$ARGUMENTS");
    expect(t).toContain("Rules (.claude/skills/grill/SKILL.md); follow 'Under the driver':");
  });

  it("grill1 AC-2: no question rule stays; the other lines are the Contract's", () => {
    const t = clarifyPrompt(grillProject(GOOD), { description: "DESC", used: ["A1", "A2"] });
    for (const s of ["at most 5", "Size the work", "Propose a stage id"]) expect(t).not.toContain(s);
    expect(t).toBe(
      [
        "# Role: clarify",
        "",
        "The driver has created the run. You only read the code and ask; you must not edit files, write a spec or a plan, run commands, commit or branch.",
        "",
        "Rules (.claude/skills/grill/SKILL.md); follow 'Under the driver':",
        "",
        "RULES-MARK for the task described below\n\n## Under the driver\n\nmore",
        "",
        "Task description:",
        "DESC",
        "",
        "- A stage id is letters then digits, like A1, and is not one already in use.",
        "- Ids already in use: A1, A2.",
      ].join("\n")
    );
  });

  it("grill1 AC-11: a missing skill, an empty body or no section throws the Contract's message", () => {
    const missing = grillProject(null);
    expect(() => clarifyPrompt(missing, { description: "d", used: [] })).toThrow(
      /^skill not found: .*grill\/SKILL\.md \(run agent-stack update\)$/
    );
    const empty = grillProject("---\nname: grill\n---\n\n  \n");
    expect(() => clarifyPrompt(empty, { description: "d", used: [] })).toThrow(
      /^skill .*grill\/SKILL\.md is out of date: no rules \(run agent-stack update --force, or add it\)$/
    );
    const old = grillProject("---\nname: grill\n---\n\nold rules\n");
    expect(() => clarifyPrompt(old, { description: "d", used: [] })).toThrow(
      /^skill .*grill\/SKILL\.md is out of date: no "## Under the driver" section \(run agent-stack update --force, or add it\)$/
    );
  });

  it("grill1 AC-11: in a run, a bad grill skill makes no clarify call, keeps next at clarify and exits 1", async () => {
    const r = repo();
    rmSync(join(r.dir, ".claude/skills/grill/SKILL.md"));
    git(r.dir, "commit", "-q", "-am", "chore: no grill");
    r.script([scout()]);
    expect(await startRun({ ...r.opts(), mode: "story", description: TASK_DESC })).toBe(1);
    expect(r.run().next).toBe("clarify");
    expect(r.logged().length).toBe(1);
    expect(text(r)).toMatch(/skill not found: .*grill\/SKILL\.md \(run agent-stack update\)/);
  });
});
