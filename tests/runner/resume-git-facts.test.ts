/** Brief 23a, items 6 and 7: a resume does not trust what git cannot confirm. */
import { afterEach, describe, expect, it } from "vitest";
import { git, put, repo, workflows, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { launch, resume, stateOf } from "./resume-fixtures.js";
import { forge, refusedResume } from "./resume-more-fixtures.js";

afterEach(cleanProjects);

const blocked: Play = () => ({ kind: "blocked", reason: "look again", questions: [] });

describe("item 6: a tree of the state that git cannot read is a refusal", () => {
  it("the state names a tree that git no longer has: the resume is refused, with the reason", async () => {
    const dir = repo();
    expect((await launch(dir, { implementer: [blocked] })).answer.kind).toBe("stop");
    // What `git gc` leaves of a tree that nothing points to: no such object.
    forge(dir, { treeNow: "1".repeat(40) });
    const text = await refusedResume(dir);
    expect(text).toContain("cannot be listed");
    expect(text).toContain("start the task again");
  });
});

describe("item 7: a commit of a human is not the commit of the run", () => {
  const steps = [{ step: "code", role: "implementer" }, { step: "commit" }, { step: "review", role: "code-reviewer" }];

  async function killedBeforeCommit(): Promise<string> {
    const dir = repo({ workflows: workflows(steps) });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [blocked] }, { task: { verify: "" } });
    // The run was killed after the code step, before the commit step began: it was not at work. A human then committed.
    forge(dir, { lastCommit: git(dir, "rev-parse", "HEAD~1"), at: 1, step: "commit", status: "running", stop: null, atWork: false, records: stateOf(dir).records.slice(0, 1) });
    return dir;
  }

  it("a run that was not at work at the commit step: the commit on top of it is refused, with the way to put it back", async () => {
    const dir = await killedBeforeCommit();
    const text = await refusedResume(dir);
    expect(text).toContain("git reset --soft");
  });

  it("the same state with the run at work: the commit is the run's, and it goes on", async () => {
    const dir = await killedBeforeCommit();
    forge(dir, { atWork: true });
    expect((await resume(dir, {})).code).toBe(0);
  });
});

describe("brief 23b item A: a hand change after a kill in a step that is no role step", () => {
  const steps = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"], onRed: "code" }, { step: "commit" }, { step: "review", role: "code-reviewer" }];

  /** A run killed while its `checks` step was at work: the state says `running` and `atWork`. */
  async function killedInChecks(): Promise<string> {
    const dir = repo({ workflows: workflows(steps) });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [blocked] });
    const s = stateOf(dir);
    forge(dir, { lastCommit: git(dir, "rev-parse", "HEAD~1"), at: 1, step: "checks", status: "running", stop: null, atWork: true, records: s.records.slice(0, 1) });
    git(dir, "reset", "-q", "--soft", "HEAD~1");
    return dir;
  }

  it("the edit of a human is named, and the checks run again", async () => {
    const dir = await killedInChecks();
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, {});
    expect(r.text).toMatch(/warning: .*by-hand\.js/);
    expect(r.text).toContain("step checks#");
  });
});
