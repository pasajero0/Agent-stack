/** Brief 23a, item 10: `.git/info/` (exclude, attributes) is watched: a role could hide its files there. */
import { afterEach, describe, expect, it } from "vitest";
import { git, put, repo, writes } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { launch } from "./resume-fixtures.js";

afterEach(cleanProjects);

describe("item 10: the files of `.git/info/`", () => {
  it.each(["exclude", "attributes"])("a role that writes .git/info/%s stops the run, and the stop names it", async (name) => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [writes(dir, "good\n", undefined, () => put(dir, `.git/info/${name}`, "hidden.txt\n"))] });
    expect(answer.kind === "stop" && answer.reason).toContain(`.git/info/${name}`);
  });
});

describe("brief 23b item B: what git writes there itself is no change", () => {
  it("a real `git gc` during a step (it writes .git/info/refs) does not stop the run", async () => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [writes(dir, "good\n", undefined, () => void git(dir, "gc", "-q"))] });
    expect(answer.kind).toBe("done");
  });

  it("a role that writes .git/info/sparse-checkout stops the run", async () => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [writes(dir, "good\n", undefined, () => put(dir, ".git/info/sparse-checkout", "/x\n"))] });
    expect(answer.kind === "stop" && answer.reason).toContain(".git/info/sparse-checkout");
  });
});
