/** The acceptance mark lies untracked in a project that does not ignore `.agents/`: it is never work of a run (live defect). */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import { GATED_WORKFLOWS, ID, ID2, runLine, writeGates } from "../runner/gate-fixtures.js";
import { committedFiles, git, put } from "../runner/cycle-fixtures.js";
import { cleanProjects, ROLES, type Json } from "../runner/fixtures.js";
import { cleanFakes, deps, doneWith, fake, reviewWith, roleRepo } from "../runner/role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const MARK = `.agents/accepted/${ID}.json`;

/** A docs-only `plan` that waits for `spec`: a scribe writes `plan.md`, a reader reviews it, then the commit. */
const PLAN: Json = {
  attempts: 2,
  steps: [
    { step: "write", role: "scribe" },
    { step: "review", role: "code-reviewer", onRed: "write" },
    { step: "commit", onRed: "write" },
  ],
};

/** A repo whose .gitignore does NOT hold `.agents/`, with `spec` accepted by a human. */
async function acceptedSpec(): Promise<string> {
  const roles = { ...ROLES, scribe: { agent: "claude-code", model: "sonnet", writes: ["docs"] } };
  const dir = roleRepo({ roles, workflows: { ...GATED_WORKFLOWS, plan: PLAN } });
  writeGates(dir, { plan: { after: ["spec"] } });
  put(dir, ".gitignore", ".claude/\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: track .agents");
  expect((await runLine(dir, "spec", ID)).answer.kind).toBe("done");
  const lines: string[] = [];
  expect(await acceptCommand(ID, { projectDir: dir, out: (l) => lines.push(l), env: {}, yes: true }), lines.join("\n")).toBe(0);
  expect(git(dir, "status", "--porcelain", "--untracked-files=all")).toContain(MARK);
  return dir;
}

describe("the mark is not work of a run", () => {
  it("a gated docs-only plan: the commit has no mark, the mark stays untracked, the answer is guaranteed, the reviewer does not see it", async () => {
    const dir = await acceptedSpec();
    const f = fake([doneWith({ report: "wrote plan.md" }), reviewWith()].map((r, i) => (i === 0 ? { ...r, writes: { "plan.md": "# plan\n" } } : r)));
    const answer = await runWorkflow(
      { projectDir: dir, workflow: "plan", task: { id: ID2, text: "Write the plan", verify: "" }, after: ID, journal: join(dir, ".claude/tmp/workflow-runs", ID2, "journal.jsonl") },
      deps(dir, f.env),
    );
    expect(answer.kind).toBe("done");
    if (answer.kind === "refused") throw new Error("refused");
    expect(committedFiles(dir)).toEqual(["plan.md"]);
    expect(existsSync(join(dir, MARK))).toBe(true);
    expect(git(dir, "ls-files", MARK)).toBe("");
    expect(answer.guaranteed).toBe(true);
    expect(answer.warnings.filter((w) => w.includes("no check ran"))).toEqual([]);
    const prompts = f.log().map((c) => c.prompt);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("plan.md");
    expect(prompts.join("\n")).not.toContain(".agents/accepted");
  });
});
