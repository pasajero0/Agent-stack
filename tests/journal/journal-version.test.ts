import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanProjects } from "../runner/fixtures.js";
import { cleanFakes, cycle, doneWith, reviewWith, roleRepo } from "../runner/role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const packageVersion: string = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf-8")).version;

describe("journal: the version of agent-stack on each line", () => {
  it("a step line has the key agentStack with the version of package.json", async () => {
    const { journal } = await cycle(roleRepo(), [doneWith(), reviewWith()]);
    const steps = journal.filter((l) => l.type === "step");
    expect(steps.length).toBeGreaterThan(0);
    for (const line of steps) expect(line.agentStack).toBe(packageVersion);
  });

  it("the answer line has the key agentStack with the version of package.json", async () => {
    const { journal } = await cycle(roleRepo(), [doneWith(), reviewWith()]);
    expect(journal.at(-1)).toMatchObject({ type: "answer", agentStack: packageVersion });
  });
});
