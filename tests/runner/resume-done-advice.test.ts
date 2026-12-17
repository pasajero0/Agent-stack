/** Brief 23a, item 13: `resume` of a done run advises `accept` only when `accept` can take the run. */
import { afterEach, describe, expect, it } from "vitest";
import { repo, workflows, writes } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { launch } from "./resume-fixtures.js";
import { refusedResume } from "./resume-more-fixtures.js";

afterEach(cleanProjects);

describe("item 13: a done run and the advice of a resume", () => {
  it("a done run with a commit: the advice is to accept it", async () => {
    const dir = repo();
    await launch(dir, { implementer: [writes(dir)] });
    expect(await refusedResume(dir)).toContain("Accept it with: agent-stack accept");
  });

  it("a done run with no commit: no advice to accept, and it says why", async () => {
    const dir = repo({ workflows: workflows([{ step: "code", role: "implementer" }, { step: "checks", run: ["test"] }]) });
    expect((await launch(dir, { implementer: [writes(dir)] }, { task: { verify: "" } })).answer.kind).toBe("done");
    const text = await refusedResume(dir);
    expect(text).not.toContain("Accept it");
    expect(text).toContain("made no commit");
  });
});
