/** story1 AC-5: the one rule of what a step runs for a job that leaves out commands. */
import { describe, expect, it } from "vitest";
import { stepNames } from "../../src/checks/step-commands.js";

const job = (leaveOut: string[] | undefined, verify = "grep -q x y"): Parameters<typeof stepNames>[1] => ({
  ...(leaveOut === undefined ? {} : { leaveOut }),
  task: { id: "t", text: "x", verify },
});

describe("story1 AC-5: stepNames", () => {
  it("story1 AC-5: a job that leaves out nothing gives the names as they are", () => {
    expect(stepNames(["test", "lint"], job(undefined))).toEqual(["test", "lint"]);
    expect(stepNames(["test", "lint"], job([]))).toEqual(["test", "lint"]);
  });

  it("story1 AC-5: a left-out name is not in the list, the others stay in their order", () => {
    expect(stepNames(["lint", "test", "task-verify"], job(["test"]))).toEqual(["lint", "task-verify"]);
  });

  it("story1 AC-5: a left-out name that the step does not have is no problem", () => {
    expect(stepNames(["lint"], job(["test", "nonesuch"]))).toEqual(["lint"]);
  });

  it("story1 AC-5: a step with only the left-out names keeps them all", () => {
    expect(stepNames(["test"], job(["test"]))).toEqual(["test"]);
    expect(stepNames(["test", "lint"], job(["lint", "test"]))).toEqual(["test", "lint"]);
  });

  it("story1 AC-5: a step with no name at all stays empty", () => {
    expect(stepNames([], job(["test"]))).toEqual([]);
  });

  it("story1 AC-5: task-verify alone of a task with no verify would run nothing: the step keeps test", () => {
    expect(stepNames(["task-verify", "test"], job(["test"], ""))).toEqual(["task-verify", "test"]);
    expect(stepNames(["task-verify", "test"], job(["test"], "  "))).toEqual(["task-verify", "test"]);
  });

  it("story1 AC-5: the default step [lint, task-verify, test] leaves test out, with or without a verify: lint is something to run", () => {
    expect(stepNames(["lint", "task-verify", "test"], job(["test"], ""))).toEqual(["lint", "task-verify"]);
    expect(stepNames(["lint", "task-verify", "test"], job(["test"]))).toEqual(["lint", "task-verify"]);
  });

  it("story1 AC-5: task-verify alone of a task with a verify is something to run: test is left out", () => {
    expect(stepNames(["task-verify", "test"], job(["test"]))).toEqual(["task-verify"]);
  });
});
