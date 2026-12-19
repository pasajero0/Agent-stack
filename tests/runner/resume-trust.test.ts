/** Fix round of brief 20: what the state file is trusted for. A decision of a human never comes from it. */
import { mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git, put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { launch, resume, RID, stateOf } from "./resume-fixtures.js";
import { commitFiles, forge, oldTestStop, refusedResume } from "./resume-more-fixtures.js";

afterEach(cleanProjects);

const PERMIT = `.agents/accepted/${RID}.tests.json`;
const bad = (dir: string) => ({ implementer: [writes(dir, "bad\n"), writes(dir, "bad\n")] });

describe("C1a: the permission of --allow-test is in its own file, never in the state", () => {
  it("--allow-test writes .agents/accepted/<id>.tests.json with the run, the paths and the time; the state has no such key", async () => {
    const dir = await oldTestStop();
    const r = await resume(dir, { implementer: [writes(dir)] }, { allowTest: ["a.test.js"] });
    expect(r.code).toBe(0);
    const file = JSON.parse(readFileSync(join(dir, PERMIT), "utf8")) as Json;
    expect(file).toMatchObject({ run: RID, paths: ["a.test.js"] });
    expect(file.time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(stateOf(dir)).not.toHaveProperty("allowedTests");
  });

  it("a state file that says allowedTests gives nothing: the stop old-test stays", async () => {
    const dir = await oldTestStop();
    forge(dir, { allowedTests: ["a.test.js"] });
    const r = await resume(dir, { implementer: [() => (put(dir, "a.test.js", "again\n"), { kind: "ok" })] });
    expect(r.code).toBe(3);
    expect(r.text).toContain("stop: old-test");
  });

  it("a second --allow-test adds to the first, in the same file", async () => {
    const dir = await oldTestStop({ "b.test.js": "t\n" });
    const both: Play = (call) => (put(dir, "a.test.js", "c\n"), put(dir, "b.test.js", "c\n"), writes(dir)(call));
    expect((await resume(dir, { implementer: [both] }, { allowTest: ["a.test.js"] })).code).toBe(3);
    const r = await resume(dir, { implementer: [writes(dir)] }, { allowTest: ["b.test.js"] });
    expect(r.code).toBe(0);
    expect((JSON.parse(readFileSync(join(dir, PERMIT), "utf8")) as Json).paths).toEqual(["a.test.js", "b.test.js"]);
  });

  it("a permission file that cannot be read: the resume is refused with that reason, and nothing is allowed", async () => {
    const dir = await oldTestStop();
    put(dir, PERMIT, "{ not json");
    const text = await refusedResume(dir);
    expect(text).toContain(`${RID}.tests.json`);
    expect(text).toContain("cannot be read");
    expect(readFileSync(join(dir, PERMIT), "utf8")).toBe("{ not json");
  });

  it("a permission file of another shape is the same refusal", async () => {
    const dir = await oldTestStop();
    put(dir, PERMIT, JSON.stringify({ run: RID, paths: "all" }));
    expect(await refusedResume(dir)).toContain("cannot be read");
    put(dir, PERMIT, JSON.stringify({ run: "r-20200101-000000", paths: ["a.test.js"], time: "x" }));
    expect(await refusedResume(dir)).toContain("cannot be read");
  });
});

describe("C1b: the base of the state is the base of the run", () => {
  /** Two commits before the task, so that the base has a parent. */
  async function stopped(): Promise<string> {
    const dir = repo();
    git(dir, "commit", "-q", "--allow-empty", "-m", "chore: second");
    const { answer } = await launch(dir, { implementer: [() => ({ kind: "blocked", reason: "no key", questions: [] })] });
    expect(answer.kind).toBe("stop");
    return dir;
  }

  it.each([
    ["the first commit of the repository (more commits than the run made)", (d: string) => git(d, "rev-list", "--max-parents=0", "HEAD")],
    ["a commit that is not an ancestor of the last commit", (d: string) => git(d, "commit-tree", "HEAD^{tree}", "-m", "alien")],
    ["a word that is no commit", () => "main"],
    ["a sha that is no object", () => "0123456789abcdef0123456789abcdef01234567"],
  ])("a base that is %s is refused", async (_what, base) => {
    const dir = await stopped();
    forge(dir, { base: base(dir) });
    expect(await refusedResume(dir)).toContain("base");
  });

  it("the base of the run itself goes on", async () => {
    const dir = await stopped();
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(0);
  });

  it("a record that holds a commit the run did not make is refused", async () => {
    const dir = await stopped();
    const s = stateOf(dir);
    forge(dir, { records: [...s.records, { step: "commit", attempt: 1, outcome: "ok", commit: git(dir, "rev-parse", "HEAD~1") }] });
    expect(await refusedResume(dir)).toContain("base");
  });
});

describe("C1c: the cap of attempts is never above attempt + the attempts of the workflow", () => {
  it("a forged attemptCap is cut: the run stops when the workflow's own attempts after this one are used", async () => {
    const dir = repo();
    expect((await launch(dir, bad(dir))).answer.kind).toBe("stop");
    forge(dir, { attemptCap: 6 });
    const r = await resume(dir, { implementer: [writes(dir, "bad\n"), writes(dir, "bad\n"), writes(dir, "bad\n")] });
    expect(r.code).toBe(3);
    expect(r.text).toContain("all 4 attempts are used");
  });

  it("an attempt below 1 does not give an extra attempt", async () => {
    const dir = repo();
    await launch(dir, bad(dir));
    forge(dir, { attempt: -5, attemptCap: 2 });
    const r = await resume(dir, { implementer: [writes(dir, "bad\n"), writes(dir, "bad\n"), writes(dir, "bad\n")] });
    expect(r.code).toBe(3);
    expect(r.text).toContain("all 2 attempts are used");
    // The attempt counts from 1: one more try of the writer, not seven.
    expect(r.calls.filter((c) => c.name === "implementer")).toHaveLength(1);
  });
});

describe("W4: the step at the saved index is the saved step", () => {
  it("another name at the index is refused", async () => {
    const dir = repo();
    await launch(dir, bad(dir));
    forge(dir, { step: "review" });
    expect(await refusedResume(dir)).toContain("step");
  });

  it.each([99, -1])("an index %i out of range is refused", async (at) => {
    const dir = repo();
    await launch(dir, bad(dir));
    forge(dir, { at });
    expect(await refusedResume(dir)).toContain("step");
  });
});

describe("W5: --allow-test names an ordinary file at the base", () => {
  it.each([
    ["a folder", "d.test.js", "a folder"],
    ["a link", "l.test.js", "link"],
    ["an absolute path", "/etc/hosts", "from the root"],
    ["a path with ..", "../a.test.js", "from the root"],
    ["a path with .", "./a.test.js", "from the root"],
  ])("%s is refused", async (_what, path, word) => {
    const dir = repo();
    commitFiles(dir, { "a.test.js": "t\n", "d.test.js/inner.js": "x\n" });
    symlinkSync("a.test.js", join(dir, "l.test.js"));
    git(dir, "add", "-A", "-f");
    git(dir, "commit", "-q", "-m", "test: link");
    const change: Play = () => (put(dir, "a.test.js", "changed\n"), { kind: "ok" });
    expect((await launch(dir, { implementer: [change] })).answer.kind).toBe("stop");
    expect(await refusedResume(dir, { allowTest: [path] })).toContain(word);
  });
});

describe("W6: an allowed test is skipped only while it is an ordinary file", () => {
  const replace = (dir: string, how: "folder" | "link" | "gone"): Play => (call) => {
    rmSync(join(dir, "a.test.js"));
    if (how === "folder") mkdirSync(join(dir, "a.test.js"));
    if (how === "link") symlinkSync("old.txt", join(dir, "a.test.js"));
    return writes(dir)(call);
  };

  it.each(["folder", "link", "gone"] as const)("an allowed test that is replaced (%s) stops again", async (how) => {
    const dir = await oldTestStop();
    const r = await resume(dir, { implementer: [replace(dir, how)] }, { allowTest: ["a.test.js"] });
    expect(r.code).toBe(3);
    expect(r.text).toContain("stop: old-test");
  });
});

describe("W10: --allow-test and --accept-norm need a terminal", () => {
  it("--allow-test without a terminal is refused, and the folder stays as it was", async () => {
    const dir = await oldTestStop();
    expect(await refusedResume(dir, { allowTest: ["a.test.js"] }, { io: { tty: false } })).toContain("terminal");
  });

  it("--accept-norm without a terminal is refused", async () => {
    const dir = await oldTestStop();
    expect(await refusedResume(dir, { acceptNorm: "why" }, { io: { tty: false } })).toContain("terminal");
  });

  it("a plain resume without a terminal is allowed", async () => {
    const dir = repo();
    await launch(dir, { implementer: [() => ({ kind: "blocked", reason: "no key", questions: [] })] });
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { tty: false } });
    expect(r.code).toBe(0);
  });

  it("the permission file is not written by a refusal", async () => {
    const dir = await oldTestStop();
    await refusedResume(dir, { allowTest: ["a.test.js"] }, { io: { tty: false } });
    expect(() => readFileSync(join(dir, PERMIT))).toThrow();
  });
});
