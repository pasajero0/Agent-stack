/** story1 AC-9 to AC-12, AC-35: what a story refuses before the first run, with no run started and no file written. */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { SANDBOX } from "../../src/runner/lock.js";
import { commitFile, handJournal } from "./gate-fixtures.js";
import { git, put } from "./cycle-fixtures.js";
import { cleanProjects, snapshot } from "./fixtures.js";
import { cleanFakes, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, PLAN_PATH, planText, runIds, stateOf, story, storyRepo, task } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

/** A refused call: exit 1, no role called, and each file of the project as it was. */
async function refused(dir: string, over: { id?: string; from?: string } = {}) {
  const before = snapshot(dir);
  const r = await story(dir, [...task(1), ...task(2), reviewWith()], over.from === undefined ? {} : { from: over.from }, {}, over.id ?? PLAN_ID);
  expect(r.code).toBe(1);
  expect(r.text).toContain("refused: the story did not start, and nothing is changed");
  expect(r.log).toHaveLength(0);
  expect(snapshot(dir)).toEqual(before);
  return r;
}

/** A second run that a human accepted, with the given files. */
async function acceptedRun(dir: string, id: string, workflow: string, files: Record<string, string>): Promise<void> {
  let sha = "";
  for (const [path, text] of Object.entries(files)) sha = commitFile(dir, path, text);
  handJournal(dir, id, { workflow, commits: [sha] });
  expect(await acceptCommand(id, { projectDir: dir, out: () => undefined, env: {}, yes: true })).toBe(0);
}

describe("story1 AC-9: the refusals before the first run", () => {
  it("story1 AC-9: a refusal leaves no folder that the call made, not even an empty one", async () => {
    const dir = await storyRepo();
    rmSync(join(dir, ".claude/tmp"), { recursive: true, force: true });
    const r = await story(dir, [], {}, {}, "r-20261217-090009");
    expect(r.code).toBe(1);
    expect(existsSync(join(dir, ".claude/tmp"))).toBe(false);
  });

  it("story1 AC-9: an id that is not a run id", async () => {
    const dir = await storyRepo();
    expect((await refused(dir, { id: "../../etc/x" })).text).toContain("is not a run id");
  });

  it("story1 AC-9: a run that a human did not accept", async () => {
    const dir = await storyRepo();
    expect((await refused(dir, { id: "r-20261217-090009" })).text).toContain("is not accepted");
  });

  it("story1 AC-9: a run of a workflow that is not in `after`", async () => {
    const dir = await storyRepo();
    await acceptedRun(dir, "r-20261217-090005", "task", { "docs/x/PLAN.md": planText() });
    expect((await refused(dir, { id: "r-20261217-090005" })).text).toContain('is a run of "task"');
  });

  it("story1 AC-9: accepted commits that are not in the history of HEAD", async () => {
    const dir = await storyRepo();
    git(dir, "reset", "-q", "--hard", "HEAD~1");
    expect((await refused(dir)).text).toContain("is not in the history of HEAD");
  });

  it("story1 AC-9: HEAD is detached", async () => {
    const dir = await storyRepo();
    git(dir, "checkout", "-q", "--detach");
    expect((await refused(dir)).text).toContain("HEAD is detached");
  });

  it("story1 AC-9: the branch is the base branch", async () => {
    const dir = await storyRepo();
    git(dir, "checkout", "-q", "-B", "main");
    expect((await refused(dir)).text).toContain('the base branch "main"');
  });

  it("story1 AC-9: an accepted run that has not exactly one PLAN.md", async () => {
    const dir = await storyRepo();
    const sha = commitFile(dir, "docs/a/PLAN.md", planText());
    git(dir, "commit", "-q", "--allow-empty", "-m", "chore: x");
    put(dir, "docs/b/PLAN.md", planText());
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "--amend", "--no-edit");
    const two = git(dir, "rev-parse", "HEAD");
    handJournal(dir, "r-20261217-090006", { workflow: "plan", commits: [sha, two] });
    expect(await acceptCommand("r-20261217-090006", { projectDir: dir, out: () => undefined, env: {}, yes: true })).toBe(0);
    expect((await refused(dir, { id: "r-20261217-090006" })).text).toMatch(/has [02] PLAN\.md files/);
  });

  it("story1 AC-9: a switchboard with no story file", async () => {
    const dir = await storyRepo();
    put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json" }));
    rmSync(join(dir, ".agents/switchboard/story.json"));
    expect((await refused(dir)).text).toContain("has no story file");
  });

  it("story1 AC-9: a story file with a mistake", async () => {
    const dir = await storyRepo();
    put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: ["test"], end: "story-end", fix: "task" }));
    expect((await refused(dir)).text).toContain("story.json");
  });
});

describe("story1 AC-10: the tasks of the plan", () => {
  const FLOWS = {
    docs: { steps: [{ step: "write", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "commit" }] },
    bare: { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }] },
    short: { steps: [{ step: "code", role: "implementer" }, { step: "commit" }] },
  };
  const block = (n: number | string, fields: Record<string, string>): string =>
    `## Task ${n}: t\n\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n")}\n`;
  const full = { Workflow: "task", Criteria: "AC-1", Text: "do it", Verify: "true" };

  async function planOf(text: string, more: { workflows?: Record<string, unknown>; gates?: Record<string, unknown> } = {}): Promise<string> {
    const dir = await storyRepo({ plan: `# Plan\n\n${text}`, ...more });
    return (await refused(dir)).text;
  }

  it("story1 AC-10: a plan with no task", async () => {
    expect(await planOf("nothing here\n")).toContain("has no task");
  });

  it("story1 AC-10: two tasks with one number", async () => {
    expect(await planOf(block(1, full) + block("01", full))).toContain("the number 1 is used by more than one task");
  });

  it("story1 AC-10: a task with no workflow, no text or no verify: one line for each", async () => {
    const text = await planOf(block(1, { ...full, Workflow: "" }) + block(2, { ...full, Text: "" }) + block(3, { ...full, Verify: "" }));
    expect(text).toContain("Task 1: has no Workflow");
    expect(text).toContain("Task 2: has no Text");
    expect(text).toContain("Task 3: has no Verify");
  });

  it("story1 AC-10: a task whose workflow does not exist, has a gate, has no commit step or runs no task-verify", async () => {
    const text = await planOf(
      block(1, { ...full, Workflow: "nope" }) + block(2, { ...full, Workflow: "docs" }) + block(3, { ...full, Workflow: "bare" }) + block(4, { ...full, Workflow: "short" }),
      { workflows: FLOWS, gates: { docs: { after: ["plan"] } } },
    );
    expect(text).toContain('Task 1: the workflow "nope" is not a workflow');
    expect(text).toContain('Task 2: the workflow "docs" has a gate');
    expect(text).toContain('Task 3: the workflow "bare" has no commit step');
    expect(text).toContain('Task 4: the workflow "short" does not run task-verify');
  });
});

describe("story1 AC-11: the accepted files", () => {
  it("story1 AC-11: on the first call they must be as they were at the last accepted commit", async () => {
    const dir = await storyRepo();
    commitFile(dir, PLAN_PATH, planText(3));
    const r = await refused(dir);
    expect(r.text).toContain("changed after the yes");
    expect(r.text).toContain(PLAN_PATH);
  });

  it("story1 AC-11: a first call with --from is not refused: a warning names the files that differ", async () => {
    const dir = await storyRepo();
    commitFile(dir, "work.txt", "good\n");
    commitFile(dir, PLAN_PATH, planText(3));
    const r = await story(dir, [reviewWith()], { from: "end" });
    expect(r.code).toBe(0);
    expect(r.text).toContain(`warning: the accepted files differ between the last accepted commit and HEAD: ${PLAN_PATH}`);
  });

  it("story1 AC-11: on a later call they are compared at the commit where the first call began", async () => {
    const dir = await storyRepo();
    await story(dir, [{ ...task(1)[0], output: { status: "BLOCKED", report: "no", needsHumanDecision: [] } }]);
    expect(stateOf(dir).began).toBe(git(dir, "rev-parse", "HEAD"));
    // A commit that touches an accepted file after the first call began does not block the story.
    commitFile(dir, PLAN_PATH, planText(3));
    const r = await story(dir, []);
    expect(r.text).not.toContain("changed after the yes");
    expect(r.code).toBe(3);
  });
});

describe("story1 AC-12: the tasks come from the last accepted commit", () => {
  it("story1 AC-12: a plan that changed since is not read: the task text is the accepted one", async () => {
    const dir = await storyRepo();
    commitFile(dir, PLAN_PATH, "# Plan\n\n## Task 1: changed since\n\nWorkflow: task\nText: other\nVerify: true\n");
    const r = await story(dir, [...task(1), ...task(2), reviewWith()], { from: "1" });
    expect(r.code).toBe(0);
    expect(r.log[0]!.prompt).toContain("Task 1: change number 1");
    expect(r.text).not.toContain("changed since");
    expect(runIds(dir)).toHaveLength(3);
    expect(readFileSync(join(dir, PLAN_PATH), "utf8")).toContain("changed since");
  });
});

describe("story1 AC-35: inside the sandbox of Claude Code", () => {
  it("story1 AC-35: a folder that cannot be written is refused with the line of start, and the lock is not left", async () => {
    if (process.getuid?.() === 0) return;
    const dir = await storyRepo();
    // The lock folder of the runs is open; only the folder of the runs of the runner (here it holds the plan run) cannot be written.
    const closed = join(dir, ".claude/tmp/workflow-runs");
    mkdirSync(join(dir, ".claude/tmp/runs"), { recursive: true });
    chmodSync(closed, 0o555);
    try {
      const r = await story(dir, [...task(1)]);
      expect(r.code).toBe(1);
      expect(r.text).toContain(SANDBOX);
      expect(r.log).toHaveLength(0);
    } finally {
      chmodSync(closed, 0o755);
    }
  });
});

describe("story1 AC-10: the fix workflow has a step that runs only task-verify", () => {
  const only = { fixer: { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "commit" }] } };
  const mixed = { fixer: { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"] }, { step: "commit" }] } };

  it("story1 AC-10: with fixes above 0 the story is refused, and the line names the step and the two ways", async () => {
    const dir = await storyRepo({ fix: "fixer", workflows: only });
    const r = await refused(dir);
    expect(r.text).toContain('step "checks"');
    expect(r.text).toContain("task-verify");
    expect(r.text).toContain("set `fixes` to 0");
  });

  it("story1 AC-10: with fixes 0 the same workflow is allowed", async () => {
    const dir = await storyRepo({ fix: "fixer", workflows: only, fixes: 0 });
    const r = await story(dir, [...task(1), ...task(2), reviewWith()]);
    expect(r.text).not.toContain("set `fixes` to 0");
    expect(r.text).not.toContain("refused: the story did not start");
  });

  it("story1 AC-10: a step with test and task-verify is allowed when test is left to the end, as start allows it", async () => {
    const dir = await storyRepo({ fix: "fixer", workflows: mixed });
    const r = await story(dir, [...task(1), ...task(2), reviewWith()]);
    expect(r.text).not.toContain("refused: the story did not start");
  });
});
