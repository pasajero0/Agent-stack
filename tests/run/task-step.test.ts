import { describe, expect, it } from "vitest";
import { parseTaskStep } from "../../src/run/core/rules/task-step.js";

describe("task-1 parseTaskStep", () => {
  it("task-1: gives the kind and the task id of a task step", () => {
    expect(parseTaskStep("implement:task-1")).toEqual({ kind: "implement", task: "task-1" });
    expect(parseTaskStep("related:A2.T3")).toEqual({ kind: "related", task: "A2.T3" });
  });
  it("task-1: gives null for a step without a task id or an unknown step", () => {
    expect(parseTaskStep("gate:accept")).toBeNull();
    expect(parseTaskStep("implement:")).toBeNull();
    expect(parseTaskStep("scout:x")).toBeNull();
  });
});
