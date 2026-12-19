/** Last fix round of brief 20: the acceptance marks are no hand change at a resume. Brief 23a: they are a change of rule files, and need the yes of a human. */
import { afterEach, describe, expect, it } from "vitest";
import { git, put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { launch, resume } from "./resume-fixtures.js";

afterEach(cleanProjects);

const stopReview: Play = () => ({ kind: "blocked", reason: "look again", questions: [] });
const MARK = ".agents/accepted/r-20261215-100000.json";

/** A run that stopped at the review; `seen` is true when git does not ignore `.agents/`. */
async function stopped(seen: boolean): Promise<string> {
  const dir = repo();
  if (seen) {
    put(dir, ".gitignore", ".claude/\n");
    git(dir, "add", "-A", "-f", ".gitignore", ".agents");
    git(dir, "commit", "-q", "-m", "chore: .agents is tracked");
  }
  expect((await launch(dir, { implementer: [writes(dir)], "code-reviewer": [stopReview] })).answer.kind).toBe("stop");
  return dir;
}

describe("W-a: the acceptance marks are no hand change", () => {
  it("a mark that `accept` wrote after the stop is not named, and no check runs again (git does not ignore .agents/)", async () => {
    const dir = await stopped(true);
    put(dir, MARK, "{}\n");
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(r.text).not.toContain("by hand");
    // Brief 23a: a mark is a rule file (a role could forge it), so it is named as one, and not as a file changed by hand.
    expect(r.text).toContain(`rule file: ${MARK}`);
    expect(r.text).not.toMatch(/warning: .*r-20261215-100000\.json/);
    expect(r.calls.map((c) => c.name)).toEqual(["code-reviewer"]);
    expect(r.text.match(/step checks/g)).toBeNull();
  });
});

describe("W-b: `.agents/accepted/` is a change of rule files at a resume (brief 23a, item 1)", () => {
  it("a mark of another run after the stop: the resume needs the yes of a human at a terminal", async () => {
    const dir = await stopped(false);
    put(dir, MARK, "{}\n");
    const asked: string[] = [];
    const r = await resume(dir, {}, {}, { io: { ask: (q) => (asked.push(q), Promise.resolve("yes")), tty: false } });
    expect(r.code).toBe(1);
    expect(r.text).toContain(MARK);
    expect(asked).toEqual([]);
  });

  it("a real rule file still needs the yes", async () => {
    const dir = await stopped(false);
    put(dir, ".claude/rules/new.md", "x\n");
    const asked: string[] = [];
    await resume(dir, {}, {}, { io: { ask: (q) => (asked.push(q), Promise.resolve("yes")) } });
    expect(asked).toHaveLength(1);
  });
});
