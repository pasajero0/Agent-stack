/** story1 AC-6: a job with a review base: a role that reads and `{files}` see from it; the guards keep the start of the run. */
import { afterEach, describe, expect, it } from "vitest";
import { headSha } from "../../src/run/adapters/git/git.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { Answer, Job, RoleRequest } from "../../src/runner/types.js";
import { committedFiles, git, log, ok, put, quiet, repo, workflows, writes } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, deps, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const commit = (dir: string, message: string): string => {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", message);
  return headSha(dir);
};

/** A repo with an old test file and a commit that changes it and adds a source file; the review base is the commit before. */
function earlier(make: () => string): { dir: string; reviewBase: string; start: string } {
  const dir = make();
  put(dir, "a.test.txt", "old test\n");
  const reviewBase = commit(dir, "test: an old test");
  put(dir, "a.test.txt", "old test, changed by an earlier task\n");
  put(dir, "earlier.ts", "export const EARLIER_MARK = 1;\n");
  const start = commit(dir, "feat: an earlier task");
  return { dir, reviewBase, start };
}

async function go(dir: string, over: Partial<Job>): Promise<{ answer: Answer; calls: RoleRequest[] }> {
  const calls: RoleRequest[] = [];
  const answer = await runWorkflow(
    { projectDir: dir, workflow: "task", task: { id: "t1", text: "Write the work file", verify: "grep -q good work.txt" }, ...over },
    { ...quiet(), callRole: async (call) => (calls.push(call), call.name === "implementer" ? writes(dir)(call) : ok) },
  );
  return { answer, calls };
}

describe("story1 AC-6: a review base", () => {
  it("story1 AC-6: each role gets the review base when the job has one, else the start of the run", async () => {
    const { dir, reviewBase, start } = earlier(repo);
    const withBase = await go(dir, { reviewBase });
    expect(withBase.answer.kind).toBe("done");
    expect(withBase.calls.map((c) => c.base)).toEqual([reviewBase, reviewBase]);
    const plain = earlier(repo);
    const without = await go(plain.dir, {});
    expect(without.calls.map((c) => c.base)).toEqual([plain.start, plain.start]);
    expect(start).not.toBe(reviewBase);
  });

  it("story1 AC-6: {file} is filled from the files that changed since the review base", async () => {
    const { dir, reviewBase } = earlier(() => repo({ workflows: workflows([{ step: "code", role: "implementer" }, { step: "each", run: ["each"] }, { step: "commit" }]) }));
    const { answer } = await go(dir, { reviewBase, task: { id: "t1", text: "x", verify: "" } });
    expect(answer.kind).toBe("done");
    expect(log(dir)).toEqual(["./earlier.ts"]);
  });

  it("story1 AC-6: with no review base {file} is filled from the start of the run only", async () => {
    const { dir } = earlier(() => repo({ workflows: workflows([{ step: "code", role: "implementer" }, { step: "each", run: ["each"] }, { step: "commit" }]) }));
    const { answer } = await go(dir, { task: { id: "t1", text: "x", verify: "" } });
    expect(answer.kind).toBe("done");
    expect(log(dir)).toEqual([]);
  });

  it("story1 AC-6: the guards and the commit keep the start: a file that an earlier task changed is no old-test change, and is not committed", async () => {
    const { dir, reviewBase } = earlier(repo);
    const { answer } = await go(dir, { reviewBase });
    expect(answer.kind).toBe("done");
    expect(committedFiles(dir)).toEqual(["work.txt"]);
  });

  it("story1 AC-6: the diff in the prompt of the real reader starts at the review base", async () => {
    const { dir, reviewBase } = earlier(roleRepo);
    const f = fake([doneWith(), reviewWith()]);
    const answer = await runWorkflow({ projectDir: dir, workflow: "task", task: { id: "t1", text: "x", verify: "grep -q good work.txt" }, reviewBase }, deps(dir, f.env));
    expect(answer.kind).toBe("done");
    const reader = f.log()[1]!.prompt;
    expect(reader).toContain("EARLIER_MARK");
    expect(reader).toContain("changed by an earlier task");
  });

  it("story1 AC-6: the diff of a usual run has only the work of the run", async () => {
    const { dir } = earlier(roleRepo);
    const f = fake([doneWith(), reviewWith()]);
    await runWorkflow({ projectDir: dir, workflow: "task", task: { id: "t1", text: "x", verify: "grep -q good work.txt" } }, deps(dir, f.env));
    const reader = f.log()[1]!.prompt;
    expect(reader).not.toContain("EARLIER_MARK");
    expect(reader).toContain("work.txt");
  });
});
