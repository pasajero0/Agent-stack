/** Brief 23a, item 14: the line "A human allowed ..." is in the task text once, however often the run is resumed. */
import { afterEach, describe, expect, it } from "vitest";
import { git, put, repo, type Play } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { launch, resume, stateOf } from "./resume-fixtures.js";

afterEach(cleanProjects);

describe("item 14: one line for the allowed old tests", () => {
  it("two resumes after the allow: the text of the state holds the line once", async () => {
    const dir = repo();
    put(dir, "a.test.js", "t\n");
    git(dir, "add", "-A", "-f");
    git(dir, "commit", "-q", "-m", "test: a");
    const change: Play = () => (put(dir, "a.test.js", "changed\n"), { kind: "ok" });
    expect((await launch(dir, { implementer: [change] })).answer.kind).toBe("stop");
    const again: Play = () => ({ kind: "blocked", reason: "no key", questions: [] });
    expect((await resume(dir, { implementer: [again] }, { allowTest: ["a.test.js"] })).code).toBe(3);
    expect((await resume(dir, { implementer: [again] }, { comment: "try again" })).code).toBe(3);
    const text = stateOf(dir).task.text as string;
    expect(text.match(/A human allowed this task/g)).toHaveLength(1);
    expect(text).toContain("try again");
  });
});
