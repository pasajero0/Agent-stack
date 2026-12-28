import { describe, expect, it } from "vitest";
import type { RunSummary } from "../../src/journal/stats-count.js";
import { errorBudgetLine, taskRunsLine } from "../../src/journal/stats-task-runs.js";

const run = (id: string, workflow: string, killed = false): RunSummary => ({
  id,
  workflow,
  end: "done",
  stops: [],
  stopKinds: [],
  killed,
  work: 60,
  codePasses: 1,
  wait: 0,
  steps: new Map(),
  costSteps: [],
});

describe("task runs line and error budget: edges", () => {
  it("runs without any task run give task runs: none", () => {
    expect(taskRunsLine([run("r-1", "docs")])).toBe("task runs: none");
  });

  it("runs without any task run give error budget: no task run", () => {
    expect(errorBudgetLine([run("r-1", "docs")], 4)).toBe("error budget: no task run");
  });

  it("the budget is within when the errors equal the target, spent at one more", () => {
    const runs = (n: number): RunSummary[] => Array.from({ length: 5 }, (_, i) => run(`r-${i}`, "task", i < n));
    expect(errorBudgetLine(runs(2), 2)).toBe("error budget: 2 errors in the last 5 task runs, target at most 2: within");
    expect(errorBudgetLine(runs(3), 2)).toBe("error budget: 3 errors in the last 5 task runs, target at most 2: spent");
  });
});
