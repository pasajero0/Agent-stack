/** Last fix round of brief 20, N3: a stop of the write rules is not cleared by a second try, and a kill between two steps blames no role. */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git, put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { launch, resume, RID, stateOf } from "./resume-fixtures.js";
import { commitFiles, forge, lockOf, refusedResume, until } from "./resume-more-fixtures.js";

afterEach(cleanProjects);

const hang = new Promise<never>(() => undefined);
const deadLock = (dir: string): void => put(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: RID, pid: 2 ** 22 + 12345 }));
const trail = (dir: string): string[] => stateOf(dir).records.map((r: Json) => `${r.step}#${r.attempt} ${r.outcome}`);

describe("N3: the files of a stop of the write rules must be put back before a resume", () => {
  it("a reader that wrote a file: the stop, a refused plain resume that names the file and the role, then the file is removed and the run goes on", async () => {
    const dir = repo();
    const writing: Play = () => (put(dir, "by-reader.txt", "x\n"), { kind: "ok" });
    const first = await launch(dir, { implementer: [writes(dir)], "code-reviewer": [writing] });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("blocked");
    expect(stateOf(dir).wrongFiles).toMatchObject({ role: "code-reviewer", paths: ["by-reader.txt"] });
    const text = await refusedResume(dir);
    expect(text).toContain("by-reader.txt");
    expect(text).toContain("code-reviewer");
    expect(text).toContain(`git checkout ${stateOf(dir).wrongFiles.before} -- by-reader.txt`);
    rmSync(join(dir, "by-reader.txt"));
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.name)).toContain("code-reviewer");
    expect(stateOf(dir).wrongFiles).toBeNull();
  });

  it("a file that is changed but not put back is refused again, also with --comment", async () => {
    const dir = repo();
    const writing: Play = () => (put(dir, "by-reader.txt", "x\n"), { kind: "ok" });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [writing] });
    expect(await refusedResume(dir, { comment: "go on anyway" })).toContain("by-reader.txt");
  });

  it("a killed reader: the first resume stops, the second is refused, the third goes on after the file is removed", async () => {
    const dir = repo();
    void launch(dir, { implementer: [writes(dir)], "code-reviewer": [() => (put(dir, "by-reader.txt", "x\n"), hang)] });
    await until(() => existsSync(join(dir, "by-reader.txt")) && stateOf(dir).atWork === true);
    deadLock(dir);
    const one = await resume(dir, {});
    expect(one.code).toBe(3);
    expect(one.text).toContain("stop: blocked");
    expect(one.text).toContain("by-reader.txt");
    expect(one.calls).toHaveLength(0);
    expect(await refusedResume(dir)).toContain("by-reader.txt");
    rmSync(join(dir, "by-reader.txt"));
    const three = await resume(dir, {});
    expect(three.code).toBe(0);
    expect(readFileSync(join(dir, "work.txt"), "utf8")).toContain("good");
  });

  it("a kill between two steps and a hand change: the checks run again, and no role is blamed", async () => {
    const dir = repo();
    void launch(dir, { implementer: [writes(dir)], "code-reviewer": [() => hang] });
    await until(() => stateOf(dir).at === 2 && stateOf(dir).atWork === true);
    // The kill came between two steps: the state says that no step is at work.
    forge(dir, { atWork: false });
    put(dir, "by-hand.js", "export const x = 1;\n");
    deadLock(dir);
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(trail(dir)).toEqual(["code#1 ok", "checks#1 ok", "checks#1 ok", "review#1 ok", "commit#1 ok"]);
    expect(r.text).not.toContain("wrote files");
    expect(existsSync(lockOf(dir))).toBe(false);
  });

  it("an old test that a writer changed is not in the list: the rule against the base finds it again on its own", async () => {
    const dir = repo();
    commitFiles(dir, { "a.test.js": "t\n" });
    await launch(dir, { implementer: [() => (put(dir, "a.test.js", "changed\n"), { kind: "ok" })] });
    expect(stateOf(dir)).toMatchObject({ status: "stopped", wrongFiles: null });
  });

  it("the flag says a step is at work during its call, and not after it", async () => {
    const dir = repo();
    const seen: unknown[] = [];
    const peek: Play = (call) => (seen.push(stateOf(dir).atWork), writes(dir)(call));
    await launch(dir, { implementer: [peek] });
    expect(seen).toEqual([true]);
    expect(stateOf(dir).atWork).toBe(false);
    expect(git(dir, "status", "--porcelain")).toBe("");
  });
});
