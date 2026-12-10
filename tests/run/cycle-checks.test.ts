/**
 * cycle1 (T4): the cycle builds the checks of both modes (test files, the task's checkCmd, lint) and runs the dry
 * verify before a sub-task's first attempt. Spec: docs/specs/cycle1/SPEC.md, AC-1, AC-2, AC-6.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, repo, review, text, type Json, type Repo } from "./engine-fixture.js";
import { plan, toPlanApprove, type PlanSubtask } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const START_NOTE = "its verify passed before the task started";
const LIST = ["true", "test", "bash .git/test.sh", "bash .git/tf.sh", "bash .git/lint.sh", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health"];
const TEST_FILE = "tests/a.test.ts";

/** A repo with a test command, a testFile command and a lint command, so the three check items all run. */
function threeItems(): Repo {
  const r = repo({
    test: "bash .git/test.sh",
    lint: "bash .git/lint.sh",
    run: { allowedCommands: LIST },
    extra: { testGlobs: ["tests/*.test.ts"], commands: { test: "bash .git/test.sh", lint: "bash .git/lint.sh", testFile: "bash .git/tf.sh" } },
  });
  for (const name of ["test", "tf", "lint"]) write(r.dir, `.git/${name}.sh`, "#!/usr/bin/env bash\nexit 0\n");
  return r;
}

const checkCmds = (r: Repo, id: string): string[] => r.run().tasks.find((t) => t.id === id)?.checks.map((c) => c.cmd) ?? [];

describe("cycle1 AC-1: the check items", () => {
  it("cycle1 AC-1: a task run runs test files, then commands.test, then lint, in this order", async () => {
    const r = threeItems();
    r.script([impl({ writes: { [TEST_FILE]: "x\n", "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const cmds = checkCmds(r, "task-1");
    expect(cmds).toHaveLength(3);
    expect(cmds[0]).toMatch(/^bash \.git\/tf\.sh .*tests\/a\.test\.ts/);
    expect(cmds[1]).toBe("bash .git/test.sh");
    expect(cmds[2]).toBe("bash .git/lint.sh");
  });

  it("cycle1 AC-1: story mode runs test files, then .claude/bin/verify T1, then lint", async () => {
    const r = threeItems();
    await toPlanApprove(r, [
      plan(),
      impl({ writes: { "hello.txt": "hello\n", [TEST_FILE]: "x\n" }, subject: "Add the hello file" }),
      review(),
      impl({ writes: { "bye.txt": "bye\n" }, subject: "Add the bye file" }),
      review(),
    ]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "a"] }) }), text(r)).toBe(0);
    const cmds = checkCmds(r, "T1");
    expect(cmds).toHaveLength(3);
    expect(cmds[0]).toMatch(/^bash \.git\/tf\.sh .*tests\/a\.test\.ts/);
    expect(cmds[1]).toBe(".claude/bin/verify T1");
    expect(cmds[2]).toBe("bash .git/lint.sh");
  });

  it("cycle1 AC-1: a story-mode F1 with every task deferred has a skipped verify entry", async () => {
    const TWO: PlanSubtask[] = [
      { id: "T1", ac: ["AC-1"], desc: "make a", verify: "test -f a.txt" },
      { id: "T2", ac: ["AC-2"], desc: "make c", verify: "test -f c.txt" },
    ];
    const blocked = (): Json => impl({ status: "BLOCKED", report: "stuck", writes: { "half.txt": "half\n" } });
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: TWO }), blocked(), blocked(), impl({ writes: { "fix.txt": "fix\n" }, subject: "Fix it" }), review()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "d one", "d two"] }) }), text(r)).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: ["r", "fix it", "a"] }) }), text(r)).toBe(0);
    const f1 = r.run().tasks.find((t) => t.id === "fix-1");
    expect(f1?.checks[0]).toMatchObject({ cmd: "(empty verify command)", skipped: true });
  });
});

describe("cycle1 AC-2: the dry verify", () => {
  /** A repo whose scripts count their runs in .git/runs: count-run.sh is red until hello.txt exists, green.sh is green. */
  function counting(test: string): Repo {
    const list = [...LIST, "bash .git/count-run.sh", "bash .git/green.sh"];
    const r = repo({ test, run: { allowedCommands: list } });
    write(r.dir, ".git/count-run.sh", "echo run >> .git/runs\ntest -f hello.txt\n");
    write(r.dir, ".git/green.sh", "echo run >> .git/runs\n");
    return r;
  }
  const runs = (r: Repo): number => {
    const f = join(r.dir, ".git/runs");
    return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").length : 0;
  };

  it("cycle1 AC-2: a sub-task with a verify runs verify --dry once before implement; Q1 runs none", async () => {
    const r = counting("true");
    await toPlanApprove(r, [
      plan({ tasks: [{ id: "T1", ac: ["AC-1", "AC-2"], verify: "bash .git/count-run.sh" }] }),
      impl({ writes: { "hello.txt": "hi\n" } }),
      review(),
    ]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "a"] }) }), text(r)).toBe(0);
    // The plan card's dry verify runs when the card is shown (1) and again after the resume (2); then the run's own
    // dry verify before implement (3) and the check (4).
    expect(runs(r)).toBe(4);
    // Red before the task: no note.
    expect(r.run().tasks[0]?.notes.join("\n")).not.toContain(START_NOTE);

    // Q1: its verify is empty, so no dry verify runs: only base-check and the check run the test command.
    const q = counting("bash .git/green.sh");
    q.script([impl({ writes: { "hello.txt": "hi\n" } })]);
    expect(await startRun({ ...q.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(q)).toBe(0);
    expect(runs(q)).toBe(2);
  });
});

describe("cycle1 AC-6: a dry verify that does not run", () => {
  it("cycle1 AC-6: a dry verify that times out exits 1 with taskBase null and attempts 0", async () => {
    const r = repo({ run: { checkTimeoutMin: 0.02, allowedCommands: ["true", "test", ".claude/bin/verify", ".claude/bin/trace", "sleep"] } });
    await toPlanApprove(r, [plan({ tasks: [{ id: "T1", ac: ["AC-1", "AC-2"], verify: "sleep 5" }] })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) })).toBe(1);
    const run = r.run();
    expect(run.next).toBe("implement:T1");
    expect(text(r)).toMatch(/timed out after .*checkTimeoutMin/);
    expect(r.logged().length).toBe(4); // scout, clarify, spec, plan: no implement call
    expect(run.tasks[0]).toMatchObject({ attempts: 0, taskBase: null });
  });

  it("cycle1 AC-6: a dry verify refused by the allow list stops at gate:limit refused-command", async () => {
    const r = repo({ test: "bash swap.sh", run: { allowedCommands: ["bash swap.sh", "true", "test", ".claude/bin/verify", ".claude/bin/trace"] } });
    // base-check runs after the approve: it rewrites T1's verify, as a hand edit would.
    write(r.dir, "swap.sh", "#!/bin/sh\nsed -i.bak 's/test -f hello.txt/npx foo/' .claude/tmp/B1/subtasks.json\n");
    chmodSync(join(r.dir, "swap.sh"), 0o755);
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: swap");
    await toPlanApprove(r, [plan()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("refused-command");
    expect(run.refused).toMatchObject({ what: "T1 verify", cmd: "npx foo" });
    expect(run.tasks.find((t) => t.id === "T1")).toMatchObject({ attempts: 0, taskBase: null });
  });
});
