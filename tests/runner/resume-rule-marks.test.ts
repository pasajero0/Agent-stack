/** Brief 23a, items 1 and 2: a mark under `.agents/accepted/` is a rule file for a resume, and it is no work of a role. */
import { afterEach, describe, expect, it } from "vitest";
import { git, put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { refusedResume } from "./resume-more-fixtures.js";
import { launch, resume, RID, stateOf } from "./resume-fixtures.js";

afterEach(cleanProjects);

const FORGED = `.agents/accepted/${RID}.tests.json`;
const OTHER = ".agents/accepted/r-20261215-100000.json";

/** The permission file of a role that gave itself the right to change an old test. */
const forgePermission = (dir: string): Play => () => {
  put(dir, FORGED, JSON.stringify({ version: 1, run: RID, paths: ["a.test.js"], time: "now" }));
  return { kind: "ok" };
};

/** A repo in which git does not ignore `.agents/`: a mark is then a new file of the work tree. */
function seenRepo(): string {
  const dir = repo();
  put(dir, ".gitignore", ".claude/\n");
  git(dir, "add", "-A", "-f", ".gitignore", ".agents");
  git(dir, "commit", "-q", "-m", "chore: .agents is tracked");
  return dir;
}

describe("item 1: a forged permission does not pass a plain resume", () => {
  it("the run stops at the forged file; a resume with no terminal names it and refuses", async () => {
    const dir = repo();
    const first = await launch(dir, { implementer: [forgePermission(dir)] });
    expect(first.answer.kind === "stop" && first.answer.reason).toContain(FORGED);
    const text = await refusedResume(dir, {}, { io: { tty: false } });
    expect(text).toContain(FORGED);
    expect(text).toContain("terminal");
  });

  it("a human at a terminal who types yes goes on; the question names the file", async () => {
    const dir = repo();
    await launch(dir, { implementer: [forgePermission(dir)] });
    const asked: string[] = [];
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { ask: (q) => (asked.push(q), Promise.resolve("yes")) } });
    expect(asked).toHaveLength(1);
    expect(r.text).toContain(`rule file: ${FORGED}`);
    expect(r.code).toBe(0);
  });

  it("a mark that a human accepted for another run meanwhile gets the same question", async () => {
    const dir = repo();
    await launch(dir, { implementer: [() => ({ kind: "blocked", reason: "no key", questions: [] })] });
    put(dir, OTHER, "{}\n");
    const asked: string[] = [];
    await resume(dir, { implementer: [writes(dir)] }, {}, { io: { ask: (q) => (asked.push(q), Promise.resolve("yes")) } });
    expect(asked).toHaveLength(1);
  });

  it("the permission that the resume itself writes is no change at the next resume", async () => {
    const dir = repo();
    put(dir, "a.test.js", "t\n");
    git(dir, "add", "-A", "-f");
    git(dir, "commit", "-q", "-m", "test: a");
    const change: Play = () => (put(dir, "a.test.js", "changed\n"), { kind: "ok" });
    expect((await launch(dir, { implementer: [change] })).answer.kind).toBe("stop");
    // The human allows the file; the writer then stops with a question, so the run stops a second time.
    const again: Play = () => ({ kind: "blocked", reason: "no key", questions: [] });
    expect((await resume(dir, { implementer: [again] }, { allowTest: ["a.test.js"] })).code).toBe(3);
    const asked: string[] = [];
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { ask: (q) => (asked.push(q), Promise.resolve("yes")) } });
    expect(asked).toEqual([]);
    expect(r.code).toBe(0);
  });
});

describe("item 2: a mark is no work of a role", () => {
  it("a mark of another run written during the call of a reviewer does not stop it as `may write nothing`", async () => {
    const dir = seenRepo();
    const marks: Play = () => (put(dir, OTHER, "{}\n"), { kind: "ok" });
    const first = await launch(dir, { implementer: [writes(dir)], "code-reviewer": [marks] });
    const stop = first.answer.kind === "stop" ? first.answer : null;
    expect(stop?.reason).not.toContain("may write nothing");
    expect((stateOf(dir) as Json).wrongFiles).toBeNull();
  });

  it("the resume after it needs a yes, not a human who deletes the mark", async () => {
    const dir = seenRepo();
    const marks: Play = () => (put(dir, OTHER, "{}\n"), { kind: "ok" });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [marks] });
    const r = await resume(dir, {});
    expect(r.text).not.toContain("wrote files against the rules of writes");
    expect(r.code).toBe(0);
    // The reviewer's step ended ok: the stop was the change of rule files, so the run goes on after it.
    expect(r.calls).toEqual([]);
    expect(stateOf(dir)).toMatchObject({ status: "done" });
  });
});
