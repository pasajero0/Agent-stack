import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import { BRANCH, DESC, impl, makeFakeExecutable, quickRepo, sh, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const HEADER = "fix(task): fix the README line";
const head = (r: Repo): string => sh(r.dir, "rev-parse", "HEAD");
const subjects = (r: Repo): string[] => sh(r.dir, "log", "--format=%s", `main..${BRANCH}`).split("\n");
const blocked = () => impl({ writes: { "README.md": "# demo\nhalf\n" }, status: "BLOCKED", report: "stuck" });
const done = (o: Parameters<typeof impl>[0] = {}) => impl({ model: "opus", writes: { "README.md": "# demo\nfixed\n" }, ...o });

/** The human commits one file on the run's branch, as between two attempts. */
function humanCommit(r: Repo, file: string, subject: string): string {
  write(r.dir, file, "human\n");
  git(r.dir, "add", file);
  git(r.dir, "commit", "-q", "-m", subject);
  return head(r);
}

/** Attempt 1 ends BLOCKED at gate:limit; the answer `r` starts attempt 2. */
async function toBlocked(r: Repo): Promise<void> {
  expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
  r.out.length = 0;
}

describe("task run: a commit made between attempts", () => {
  it("v04 AC-43: stops the run with exit 1, names the commits and leaves them on the branch", async () => {
    const r = quickRepo();
    r.script([blocked(), done()]);
    await toBlocked(r);
    const first = humanCommit(r, "one.txt", "chore: first by hand");
    const second = humanCommit(r, "two.txt", "chore: second by hand");

    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) }), text(r)).toBe(1);
    const t = text(r);
    expect(t).toContain(`${first.slice(0, 7)} chore: first by hand`);
    expect(t).toContain(`${second.slice(0, 7)} chore: second by hand`);
    expect(t).toContain("Move them off the branch, or keep them");
    expect(t).toContain("--resume");
    expect(head(r)).toBe(second);
    expect(sh(r.dir, "status", "--porcelain", "--", ".", ":!.claude/tmp")).toBe("M README.md");
    expect(r.logged().length).toBe(1);
    expect(r.run().next).toBe("implement:task-1");
  });

  it("v04 AC-43: a resume keeps the commits, and the run goes on above them", async () => {
    const r = quickRepo();
    r.script([blocked(), done()]);
    await toBlocked(r);
    const human = humanCommit(r, "one.txt", "chore: by hand");
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) })).toBe(1);

    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(subjects(r)).toEqual([HEADER, "chore: by hand"]);
    expect(sh(r.dir, "rev-parse", "HEAD~1")).toBe(human);
  });

  it("v04 AC-43: a resume after the human moved the commits off the branch goes on", async () => {
    const r = quickRepo();
    r.script([blocked(), done()]);
    await toBlocked(r);
    humanCommit(r, "one.txt", "chore: by hand");
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) })).toBe(1);
    git(r.dir, "reset", "-q", "--hard", "HEAD~1");

    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(subjects(r)).toEqual([HEADER]);
  });

  it("v04 AC-43: a kept commit that deletes a file does not make the task commit fail", async () => {
    const r = quickRepo();
    humanCommit(r, "old.txt", "chore: old file");
    r.script([blocked(), done()]);
    await toBlocked(r);
    // Only the staged deletion is committed; the role's unstaged edit stays out.
    git(r.dir, "rm", "-q", "old.txt");
    git(r.dir, "commit", "-q", "-m", "chore: drop the old file");
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) })).toBe(1);

    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(sh(r.dir, "log", "-2", "--format=%s")).toBe(`${HEADER}\nchore: drop the old file`);
  });

  it("v04 AC-43: the role's commit on top of a kept commit is the only one reset", async () => {
    const r = quickRepo();
    r.script([blocked(), done({ exec: "git add README.md && git commit -q -m sneaky" }), done()]);
    await toBlocked(r);
    humanCommit(r, "one.txt", "chore: by hand");
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) })).toBe(1);

    // The role's commit fails attempt 2, the last one: `r` gives the third.
    expect(await resumeRun({ ...r.opts({ gate: ["r", "a"] }) }), text(r)).toBe(0);
    expect(subjects(r)).toEqual([HEADER, "chore: by hand"]);
    expect(r.logged()[2]?.prompt).toContain("You made a commit");
  });
});

describe("task run: a commit made by the role in a call that fails", () => {
  it("v04 AC-43: is reset before the driver stops, so the resume does not take it for a commit from outside", async () => {
    const r = quickRepo();
    r.script([
      { expectRole: "implement", writes: { "README.md": "# demo\nfixed\n" }, exec: "git add README.md && git commit -q -m sneaky", stdout: "not json", exit: 1 },
      impl({}),
    ]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(1);
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(sh(r.dir, "rev-parse", "main"));
    expect(readFileSync(join(r.dir, "README.md"), "utf8")).toBe("# demo\nfixed\n");

    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(subjects(r)).toEqual([HEADER]);
  });
});
