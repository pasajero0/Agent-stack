/** Brief 23a, item 12: a check must stand between the last step that writes code and the commit; one after the commit proves nothing for it. */
import { afterEach, describe, expect, it } from "vitest";
import { play, repo, workflows, writes } from "../runner/cycle-fixtures.js";
import { board, cleanProjects, copy, cycle, project, WORKFLOWS } from "../runner/fixtures.js";

afterEach(cleanProjects);

const AFTER_COMMIT = [{ step: "code", role: "implementer" }, { step: "commit" }, { step: "checks", run: ["test"] }];
const WARNING = "no check ran after the code was written: this run has no guarantees";

describe("a check after the commit step", () => {
  it("the switchboard warns that the workflow has no guarantees", async () => {
    const p = copy(WORKFLOWS);
    cycle(p).steps = AFTER_COMMIT;
    delete cycle(p).attempts;
    const r = await board(project({ workflows: p }));
    expect(r.code).toBe(0);
    expect(r.text).toContain('no check after "code": this workflow has no guarantees');
  });

  it("a run of it is done with a commit, and has no guarantees", async () => {
    const dir = repo({ workflows: workflows(AFTER_COMMIT) });
    const { answer } = await play(dir, { implementer: [writes(dir)] }, { task: { verify: "" } });
    if (answer.kind !== "done") throw new Error(`not done: ${JSON.stringify(answer)}`);
    expect(answer.commit).not.toBeNull();
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings).toContain(WARNING);
  });

  it("a check between the writer and the commit still gives guarantees", async () => {
    const dir = repo({ workflows: workflows([{ step: "code", role: "implementer" }, { step: "checks", run: ["test"] }, { step: "commit" }]) });
    const { answer } = await play(dir, { implementer: [writes(dir)] }, { task: { verify: "" } });
    if (answer.kind !== "done") throw new Error(`not done: ${JSON.stringify(answer)}`);
    expect(answer.guaranteed).toBe(true);
  });
});
