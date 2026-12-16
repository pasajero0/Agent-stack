import { afterEach, describe, expect, it } from "vitest";
import { pipelines, play, repo, writes } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";

afterEach(cleanProjects);

const NO_TASK_VERIFY = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test"] }, { step: "commit" }];
const WITH_TASK_VERIFY = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"] }, { step: "commit" }];

describe("a --verify that no step would run is refused", () => {
  it("a verify and no step with task-verify: refused, no role called, the text says what to do", async () => {
    const dir = repo({ pipelines: pipelines(NO_TASK_VERIFY) });
    const { answer, calls } = await play(dir, { implementer: [writes(dir)] }, { task: { verify: "grep -q good work.txt" } });
    expect(calls).toEqual([]);
    if (answer.kind !== "refused") throw new Error("not refused");
    expect(answer.reasons.join("\n")).toContain(
      'the pipeline "task-cycle" has no step that runs the command of the task (task-verify); leave out --verify, or add "task-verify" to a step',
    );
  });

  it("no verify and no step with task-verify: it runs", async () => {
    const dir = repo({ pipelines: pipelines(NO_TASK_VERIFY) });
    const { answer } = await play(dir, { implementer: [writes(dir)] }, { task: { verify: "" } });
    expect(answer.kind).toBe("done");
  });

  it("a verify and a step with task-verify: it runs", async () => {
    const dir = repo({ pipelines: pipelines(WITH_TASK_VERIFY) });
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
  });
});
