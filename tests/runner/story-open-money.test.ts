/** A story called again after its task run stopped: the `open` line names `--more-usd` after `cost-limit`, else the plain `resume`. */
import { afterEach, describe, expect, it } from "vitest";
import { STEPS, workflows } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, doneWith, reviewWith } from "./role-fixtures.js";
import { runIds, story, storyRepo, writesFile } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const END = reviewWith();

describe("story called again after a stop", () => {
  it("a task run that stopped with cost-limit, called again, names the option for more money and has no plain resume line", async () => {
    const dir = await storyRepo({ workflows: workflows(STEPS, { limitUsd: 0.01 }) });
    const first = await story(dir, [{ ...writesFile(1), costUsd: 0.5 }, END]);
    expect(first.code).toBe(3);
    const [id] = runIds(dir);
    const again = await story(dir, [END]);
    expect(again.code).toBe(3);
    expect(again.text).toContain(`story stop: task 1 (run ${id}) stopped, and nobody went on with it`);
    expect(again.lines).toContain(`next: agent-stack resume ${id} --more-usd <n>`);
    expect(again.lines).not.toContain(`next: agent-stack resume ${id}`);
  });

  it("a task run that stopped for another reason, called again, keeps the plain resume line", async () => {
    const dir = await storyRepo();
    const first = await story(dir, [doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] })]);
    expect(first.code).toBe(3);
    const [id] = runIds(dir);
    const again = await story(dir, []);
    expect(again.code).toBe(3);
    expect(again.text).not.toContain("--more-usd");
    expect(again.lines).toContain(`next: agent-stack resume ${id}`);
  });
});
