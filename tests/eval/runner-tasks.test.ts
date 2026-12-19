/** Item 2 of brief 22: the optional `runner` object of task.json, and the refusal of a task that has none under --runner. */
import { describe, expect, it } from "vitest";
import { STOP_NAMES } from "../../src/switchboard/words.js";
import { runEval } from "./helpers.js";
import { runnerTasks } from "./runner-helpers.js";

const lines = (s: string): string[] => s.split("\n").filter((l) => l !== "");

/** The lines the checks refuse with; the run does not start (no --yes, no terminal), so a good task ends at "not started". */
function refusal(args: string[], runner: Record<string, unknown> | null, task: Record<string, unknown> = {}): string[] {
  const dir = runnerTasks(["t1"], { runner, task });
  return lines(runEval(["--tasks-dir", dir, ...args]).stderr);
}

describe("eval task.json runner object", () => {
  it("22.2: a valid object is a known key, with and without --runner", () => {
    expect(refusal([], { expect: "done" })).toEqual(["not started"]);
    expect(refusal(["--runner"], { workflow: "task", expect: "stop old-test", check: "true" })).toEqual(["not started"]);
  });

  it("22.2: --runner refuses a picked task that has no object, with one line that names it", () => {
    expect(refusal(["--runner"], null)).toEqual(["t1/task.json: runner: missing (needed with --runner)"]);
  });

  it("22.2: no flag, no object: the old way does not ask for it", () => {
    expect(refusal([], null)).toEqual(["not started"]);
  });

  it("22.2: expect is needed", () => {
    expect(refusal([], {})).toEqual(["t1/task.json: runner.expect: missing"]);
  });

  it("22.2: expect is done, or stop with a name of the runner", () => {
    const bad = "t1/task.json: runner.expect: must be done or stop <name>, with a name from: " + STOP_NAMES.join(", ");
    for (const expect_ of ["finished", "stop", "stop nothing", "stop  old-test", "done "]) {
      expect(refusal([], { expect: expect_ })).toEqual([bad]);
    }
    for (const name of STOP_NAMES) expect(refusal([], { expect: `stop ${name}` })).toEqual(["not started"]);
  });

  it("22.2: workflow and check are texts; a workflow is a name that does not start with -", () => {
    expect(refusal([], { expect: "done", workflow: "-x" })).toEqual(["t1/task.json: runner.workflow: must be a workflow name"]);
    expect(refusal([], { expect: "done", workflow: 3 })).toEqual(["t1/task.json: runner.workflow: must be a workflow name"]);
    expect(refusal([], { expect: "done", check: "  " })).toEqual(["t1/task.json: runner.check: must be a command"]);
  });

  it("22.2: the object is an object with known keys only", () => {
    expect(refusal([], { expect: "done", answers: ["a"] })).toEqual(["t1/task.json: runner: unknown key answers"]);
    expect(refusal([], ["done"] as unknown as Record<string, unknown>)).toEqual(["t1/task.json: runner: must be an object"]);
  });

  it("22.2: the old fields stay needed with --runner", () => {
    expect(refusal(["--runner"], { expect: "done" }, { check: "" })).toEqual(["t1/task.json: check: must be a command"]);
  });

  it("22.2: the stop names of the script are the StopName list of the runner", async () => {
    const script = (await import("../../scripts/eval/runner.mjs")) as { STOP_NAMES: string[] };
    expect(script.STOP_NAMES).toEqual([...STOP_NAMES]);
  });
});
