/** Last fix round of brief 20: the writer that stopped runs again, a hidden commit needs `running`, a stop of the write rules stays. */
import { afterEach, describe, expect, it } from "vitest";
import { committedFiles, git, workflows, put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { launch, resume, RID, stateOf } from "./resume-fixtures.js";
import { forge, oldTestStop, refusedResume } from "./resume-more-fixtures.js";

afterEach(cleanProjects);

const blocked: Play = () => ({ kind: "blocked", reason: "no key", questions: [] });

describe("N2 and W-c: a hidden commit needs a run that was `running` at the commit step", () => {
  it("a run that stopped at the commit step, then a commit by hand: the resume is refused, and says how to put it back", async () => {
    const dir = repo({ workflows: workflows([{ step: "code", role: "implementer" }, { step: "commit" }]) });
    const first = await launch(dir, { implementer: [() => ({ kind: "ok" })] }, { task: { verify: "" } });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("blocked");
    const last = git(dir, "rev-parse", "HEAD");
    git(dir, "commit", "-q", "--allow-empty", "-m", "chore: by hand");
    const text = await refusedResume(dir);
    expect(text).toContain("HEAD");
    expect(text).toContain(`git reset --soft ${last}`);
  });

  // Brief 23a, item 7: a run killed in the commit step was at work (`atWork: true`); the old forged state said false, and a commit of a human then passed for its own.
  it("a run that was killed at the commit step, with the commit after it, still goes on (W2)", async () => {
    const dir = repo({ workflows: workflows([{ step: "code", role: "implementer" }, { step: "commit" }, { step: "review", role: "code-reviewer" }]) });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [blocked] }, { task: { verify: "" } });
    forge(dir, { lastCommit: git(dir, "rev-parse", "HEAD~1"), at: 1, step: "commit", status: "running", stop: null, atWork: true, records: stateOf(dir).records.slice(0, 1) });
    put(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: RID, pid: 2 ** 22 + 12345 }));
    expect((await resume(dir, {})).code).toBe(0);
  });
});

describe("N1: a run that stopped at a writer step runs that writer again", () => {
  it("the writer answered BLOCKED, a human added a code file, a plain resume: the writer is called, and both files are in the commit", async () => {
    const dir = repo();
    expect((await launch(dir, { implementer: [blocked] })).answer.kind).toBe("stop");
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.name)).toContain("implementer");
    // The writer is the first step of the resume: no check runs before it, and no attempt is used.
    expect(stateOf(dir).records.map((s: Json) => `${s.step}#${s.attempt} ${s.outcome}`)).toEqual(["code#1 blocked", "code#1 ok", "checks#1 ok", "review#1 ok", "commit#1 ok"]);
    expect(committedFiles(dir)).toEqual(expect.arrayContaining(["work.txt", "by-hand.js"]));
  });

  it("with --allow-test and no comment, after a hand change, the writer is called again", async () => {
    const dir = await oldTestStop();
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, { implementer: [writes(dir)] }, { allowTest: ["a.test.js"] });
    expect(r.calls.map((c) => c.name)[0]).toBe("implementer");
    expect(stateOf(dir).records.map((s: Json) => `${s.step}#${s.attempt} ${s.outcome}`).slice(0, 3)).toEqual(["code#1 old-test", "code#1 ok", "checks#1 ok"]);
  });

  it("a stop after the writer still sends a hand change to the step after the writer", async () => {
    const dir = repo();
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [blocked] });
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, {});
    expect(r.calls.map((c) => c.name)).toEqual(["code-reviewer"]);
    expect(git(dir, "log", "-1", "--format=%s")).toBeTruthy();
  });
});
