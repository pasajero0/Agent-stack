/** Brief 20, part 1, item 11: accept works on a run that was resumed. */
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { git, pipelines, repo, writes } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { launch, resume, RID } from "./resume-fixtures.js";
import { cleanFakes } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const RED = { kind: "red", reason: "critical: the sum is wrong" } as const;

describe("item 11: accept works on a run that was resumed", () => {
  /** A pipeline that commits first and stops after the commit, so the first part has a commit of its own. */
  const steps = [{ step: "code", role: "implementer" }, { step: "commit" }, { step: "review", role: "code-reviewer" }];

  it("item 11: the commits of all parts are accepted, and the last answer counts", async () => {
    const dir = repo({ pipelines: pipelines(steps) });
    const first = await launch(dir, { implementer: [writes(dir)], "code-reviewer": [() => RED] }, { task: { verify: "" } });
    expect(first.answer.kind).toBe("stop");
    const firstCommit = git(dir, "rev-parse", "HEAD");
    // The run is not done: accept refuses.
    const lines: string[] = [];
    expect(await acceptCommand(RID, { yes: true, projectDir: dir, env: {}, out: (l) => lines.push(l) })).toBe(1);
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    const accepted: string[] = [];
    expect(await acceptCommand(RID, { yes: true, projectDir: dir, env: {}, out: (l) => accepted.push(l) })).toBe(0);
    expect(accepted).toContain(`commit: ${firstCommit}`);
    expect(accepted.filter((l) => l.startsWith("file: "))).toContain("file: work.txt");
  });
});
