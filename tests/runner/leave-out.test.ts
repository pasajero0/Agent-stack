/** story1 AC-5: a job that leaves out commands: the step does not run them, the journal does not list them. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { Answer, Job } from "../../src/runner/types.js";
import { log, ok, put, quiet, repo, workflows, writes } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";

afterEach(cleanProjects);

const CODE = { step: "code", role: "implementer" };
const COMMIT = { step: "commit" };

/** A run with a writer that writes the good work file; the reviewer, when there is one, says ok. */
async function go(dir: string, over: Partial<Job>, verify = "grep -q good work.txt"): Promise<{ answer: Answer; journal: Json[] }> {
  const journal = join(dir, "journal.jsonl");
  const answer = await runWorkflow(
    { projectDir: dir, workflow: "task", task: { id: "t1", text: "Write the work file", verify }, journal, ...over },
    { ...quiet(), callRole: async (call) => (call.name === "implementer" ? writes(dir)(call) : ok) },
  );
  const lines = readFileSync(journal, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);
  return { answer, journal: lines };
}

const ranNames = (journal: Json[], step: string): string[] =>
  journal.filter((l) => l.type === "step" && l.step === step).flatMap((l) => (l.commands as { name: string }[]).map((c) => c.name));

describe("story1 AC-5: a step leaves out commands", () => {
  it("story1 AC-5: the left-out command does not run, and the journal and the records do not list it", async () => {
    const dir = repo({ workflows: workflows([CODE, { step: "checks", run: ["test", "lint", "task-verify"] }, COMMIT]) });
    const { answer, journal } = await go(dir, { leaveOut: ["test"] });
    expect(answer.kind).toBe("done");
    expect(ranNames(journal, "checks")).toEqual(["lint", "task-verify"]);
    expect(log(dir)).toEqual(["lint"]);
    if (answer.kind !== "done") return;
    expect(answer.steps.find((s) => s.step === "checks")?.commands?.map((c) => c.name)).toEqual(["lint", "task-verify"]);
  });

  it("story1 AC-5: a job that leaves out nothing runs every command", async () => {
    const dir = repo({ workflows: workflows([CODE, { step: "checks", run: ["test", "lint", "task-verify"] }, COMMIT]) });
    const { journal } = await go(dir, {});
    expect(ranNames(journal, "checks")).toEqual(["test", "lint", "task-verify"]);
  });

  it("story1 AC-5: a name that the workflow does not have is no problem", async () => {
    const dir = repo({ workflows: workflows([CODE, { step: "checks", run: ["lint", "task-verify"] }, COMMIT]) });
    const { answer, journal } = await go(dir, { leaveOut: ["test", "nonesuch"] });
    expect(answer.kind).toBe("done");
    expect(ranNames(journal, "checks")).toEqual(["lint", "task-verify"]);
  });

  it("story1 AC-5: a step with only the left-out command still runs it", async () => {
    const dir = repo({ workflows: workflows([CODE, { step: "checks", run: ["test"] }, COMMIT]) });
    const { answer, journal } = await go(dir, { leaveOut: ["test"] }, "");
    expect(answer.kind).toBe("done");
    expect(ranNames(journal, "checks")).toEqual(["test"]);
    expect(log(dir)).toEqual(["good"]);
  });

  it("story1 AC-5: a task with no verify and a step [task-verify, test] keeps test, though test is left out", async () => {
    const dir = repo({ workflows: workflows([CODE, { step: "checks", run: ["task-verify", "test"] }, COMMIT]) });
    const { answer, journal } = await go(dir, { leaveOut: ["test"] }, "");
    expect(answer.kind).toBe("done");
    expect(ranNames(journal, "checks")).toEqual(["task-verify", "test"]);
    expect(log(dir)).toEqual(["good"]);
  });

  it("story1 AC-5: the same step of a task with a verify runs task-verify only", async () => {
    const dir = repo({ workflows: workflows([CODE, { step: "checks", run: ["task-verify", "test"] }, COMMIT]) });
    const { journal } = await go(dir, { leaveOut: ["test"] });
    expect(ranNames(journal, "checks")).toEqual(["task-verify"]);
    expect(log(dir)).toEqual([]);
  });

  it("story1 AC-5: the start still refuses a step that runs only task-verify for a task with no verify", async () => {
    const dir = repo({ workflows: workflows([CODE, { step: "checks", run: ["task-verify"] }, COMMIT]) });
    const answer = await runWorkflow({ projectDir: dir, workflow: "task", task: { id: "t1", text: "x", verify: "" }, leaveOut: ["test"] }, { ...quiet(), callRole: async () => ok });
    expect(answer.kind === "refused" && answer.reasons.join("\n")).toContain('step "checks" runs only the command of the task');
  });

  it("story1 AC-5: leaving out task-verify itself leaves no step that runs the verify of the task: refused", async () => {
    const dir = repo({ workflows: workflows([CODE, { step: "checks", run: ["task-verify", "lint"] }, COMMIT]) });
    const answer = await runWorkflow({ projectDir: dir, workflow: "task", task: { id: "t1", text: "x", verify: "true" }, leaveOut: ["task-verify"] }, { ...quiet(), callRole: async () => ok });
    expect(answer.kind).toBe("refused");
  });
});

describe("story1 AC-5: the reader is told which commands this workflow leaves out", () => {
  const withReader = (steps: Json[]): string => repo({ workflows: workflows([CODE, ...steps, { step: "review", role: "code-reviewer" }, COMMIT]) });

  async function told(dir: string, over: Partial<Job>, verify = "grep -q good work.txt"): Promise<string[] | undefined> {
    const seen: (string[] | undefined)[] = [];
    await runWorkflow(
      { projectDir: dir, workflow: "task", task: { id: "t1", text: "x", verify }, ...over },
      { ...quiet(), callRole: async (call) => (call.name === "implementer" ? writes(dir)(call) : (seen.push(call.leftToEnd), ok)) },
    );
    return seen[0];
  }

  it("story1 AC-5: a step that really leaves a command out names it, once, in the order of the workflow", async () => {
    const dir = withReader([{ step: "a", run: ["test", "lint", "task-verify"] }, { step: "b", run: ["task-verify", "lint"] }]);
    expect(await told(dir, { leaveOut: ["lint", "test", "nonesuch"] })).toEqual(["test", "lint"]);
  });

  it("story1 AC-5: a step that keeps the command by the rule says nothing about it", async () => {
    const dir = withReader([{ step: "a", run: ["task-verify", "test"] }]);
    expect(await told(dir, { leaveOut: ["test"] }, "")).toEqual([]);
    const only = withReader([{ step: "a", run: ["test"] }, { step: "b", run: ["task-verify"] }]);
    expect(await told(only, { leaveOut: ["test"] })).toEqual([]);
  });

  it("story1 AC-5: a command that one step leaves out and another step runs is not told", async () => {
    const dir = withReader([{ step: "a", run: ["test"] }, { step: "b", run: ["test", "lint"] }]);
    expect(await told(dir, { leaveOut: ["test"] }, "")).toEqual([]);
  });

  it("story1 AC-5: a usual run gives the reader no such fact at all", async () => {
    const dir = withReader([{ step: "a", run: ["test", "task-verify"] }]);
    expect(await told(dir, {})).toBeUndefined();
  });
});
