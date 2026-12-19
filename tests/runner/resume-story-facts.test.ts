/** story1 AC-7: a run that stopped keeps the commands it leaves out and its review base; a resume checks both. */
import { readFileSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { headSha } from "../../src/run/adapters/git/git.js";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import { git, put, writes, workflows, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { fakeDeps, folderBytes, journalLines, journalOf, launch, resume, RID, stateFileOf, stateOf } from "./resume-fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const blocked: Play = () => ({ kind: "blocked", reason: "no key", questions: ["which key?"] });
const FLOWS = {
  ...workflows(),
  plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] },
  "story-end": { steps: [{ step: "review", role: "code-reviewer" }] },
};
const story = (atEnd: string[]): Json => ({ after: ["plan"], atEnd, end: "story-end", fix: "task", fixes: 1 });

/** A repo with the story file; an old test and an earlier commit sit between the review base and the start of the run. */
function storyRepo(atEnd: string[] | null = ["test"]): { dir: string; reviewBase: string } {
  const dir = roleRepo({ workflows: FLOWS });
  const index = { workflows: "./workflows.json", roles: "./roles.json", ...(atEnd === null ? {} : { story: "./story.json" }) };
  put(dir, ".agents/switchboard/switchboard.json", JSON.stringify(index));
  if (atEnd !== null) put(dir, ".agents/switchboard/story.json", JSON.stringify(story(atEnd)));
  put(dir, "a.txt", "a\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: a");
  const reviewBase = headSha(dir);
  put(dir, "EARLIER.txt", "EARLIER_MARK\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "feat: earlier");
  return { dir, reviewBase };
}

/** The state file with one key changed by hand. */
function edit(dir: string, change: (s: Json) => void): void {
  const state = stateOf(dir);
  change(state);
  writeFileSync(stateFileOf(dir), JSON.stringify(state, null, 2));
}

const commandNames = (dir: string): string[] => journalLines(dir).flatMap((l) => ((l.commands ?? []) as { name: string }[]).map((c) => c.name));

describe("story1 AC-7: the state keeps the two facts", () => {
  it("story1 AC-7: a stopped run of a story has both facts in its state, and a usual run has neither key", async () => {
    const { dir, reviewBase } = storyRepo();
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"], reviewBase } });
    expect(stateOf(dir).leaveOut).toEqual(["test"]);
    expect(stateOf(dir).reviewBase).toBe(reviewBase);
    const plain = storyRepo();
    await launch(plain.dir, { implementer: [blocked] });
    expect("leaveOut" in stateOf(plain.dir)).toBe(false);
    expect("reviewBase" in stateOf(plain.dir)).toBe(false);
  });

  it("story1 AC-7: a state of 0.7.0, with neither key, goes on", async () => {
    const { dir } = storyRepo();
    await launch(dir, { implementer: [blocked] });
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "go on" });
    expect(r.code).toBe(0);
    expect(commandNames(dir)).toContain("test");
  });

  it("story1 AC-7: a resume leaves out the same commands and gives the same review base to each role", async () => {
    const { dir, reviewBase } = storyRepo();
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"], reviewBase } });
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "go on" });
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.base)).toEqual([reviewBase, reviewBase]);
    expect(commandNames(dir)).not.toContain("test");
    expect(commandNames(dir)).toContain("task-verify");
    // The facts stay in the state for a second stop.
    expect(stateOf(dir).leaveOut).toEqual(["test"]);
  });

  it("story1 AC-7: the real roles with the fake claude: a stopped run with leaveOut test goes on without test, and the reader sees from the review base", async () => {
    const { dir, reviewBase } = storyRepo();
    const f = fake([doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] })]);
    const job = { projectDir: dir, workflow: "task", task: { id: RID, text: "Write the work file", verify: "grep -q good work.txt" }, journal: journalOf(dir), stateFile: stateFileOf(dir), leaveOut: ["test"], reviewBase };
    expect((await runWorkflowLocked(job, fakeDeps(dir, f.env))).kind).toBe("stop");
    const g = fake([doneWith(), reviewWith()]);
    const r = await resume(dir, {}, { comment: "the key is in the vault" }, { io: { env: g.env, deps: undefined } });
    expect(r.code).toBe(0);
    expect(commandNames(dir)).not.toContain("test");
    expect(commandNames(dir)).toContain("task-verify");
    expect(g.log()[1]!.prompt).toContain("EARLIER_MARK");
  });
});

describe("story1 AC-7: a resume says what the state takes away", () => {
  const says = (dir: string): string[] => (stateOf(dir).warnings as string[]).filter((w) => w.includes("end of the story") || w.includes("review base"));

  it("story1 AC-7: a resume that carries both facts warns, with the commands and the short sha of the review base", async () => {
    const { dir, reviewBase } = storyRepo();
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"], reviewBase } });
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "go on" });
    expect(r.code).toBe(0);
    const found = says(dir);
    expect(found.some((w) => w.includes("test") && w.includes("not run"))).toBe(true);
    expect(found.some((w) => w.includes(reviewBase.slice(0, 7)))).toBe(true);
  });

  it("story1 AC-7: a state of a usual run that a role changed to leave out test is warned about, and goes on", async () => {
    const { dir } = storyRepo();
    await launch(dir, { implementer: [blocked] });
    edit(dir, (s) => (s.leaveOut = ["test"]));
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "go on" });
    expect(r.code).toBe(0);
    expect(says(dir).some((w) => w.includes("test"))).toBe(true);
  });

  it("story1 AC-7: a resume of a usual run has no such line", async () => {
    const { dir } = storyRepo();
    await launch(dir, { implementer: [blocked] });
    expect((await resume(dir, { implementer: [writes(dir)] }, { comment: "go on" })).code).toBe(0);
    expect(says(dir)).toEqual([]);
  });
});

describe("story1 AC-7: the refusals of a resume", () => {
  const refused = async (dir: string): Promise<string> => {
    const before = folderBytes(dir, ".claude/tmp/workflow-runs");
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "go on" });
    expect(r.code).toBe(1);
    expect(folderBytes(dir, ".claude/tmp/workflow-runs")).toEqual(before);
    return r.text;
  };

  it("story1 AC-7: a review base that is not a commit of this repository is refused", async () => {
    const { dir, reviewBase } = storyRepo();
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"], reviewBase } });
    edit(dir, (s) => (s.reviewBase = "0123456789abcdef0123456789abcdef01234567"));
    expect(await refused(dir)).toContain("is not a commit of this repository");
  });

  it("story1 AC-7: a review base that is no hex text, such as an option of git, is refused and never given to git", async () => {
    const { dir, reviewBase } = storyRepo();
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"], reviewBase } });
    edit(dir, (s) => (s.reviewBase = "--output=/tmp/should-not-exist"));
    expect(await refused(dir)).toContain("is not a commit of this repository");
  });

  it("story1 AC-7: a review base that is not an ancestor of the base of the run is refused", async () => {
    const { dir, reviewBase } = storyRepo();
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"], reviewBase } });
    const here = git(dir, "rev-parse", "--abbrev-ref", "HEAD");
    git(dir, "checkout", "-q", "-b", "side", reviewBase);
    put(dir, "side.txt", "side\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: side");
    const side = headSha(dir);
    git(dir, "checkout", "-q", here);
    edit(dir, (s) => (s.reviewBase = side));
    expect(await refused(dir)).toContain("is not an ancestor of the base of the run");
  });

  it("story1 AC-7: a left-out name that the story file does not list in atEnd is refused", async () => {
    const { dir } = storyRepo(["test"]);
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"] } });
    edit(dir, (s) => (s.leaveOut = ["test", "lint"]));
    expect(await refused(dir)).toContain('leaves out "lint"');
  });

  it("story1 AC-7: with no story file, any left-out name is refused", async () => {
    const { dir } = storyRepo(null);
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"] } });
    expect(await refused(dir)).toContain('leaves out "test"');
  });

  it("story1 AC-7: a left-out name that stays in atEnd goes on, also when atEnd has more names", async () => {
    const { dir } = storyRepo(["lint", "test"]);
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"] } });
    expect((await resume(dir, { implementer: [writes(dir)] }, { comment: "go on" })).code).toBe(0);
  });

  it("story1 AC-7: a state whose leaveOut is not a list of texts, or whose review base is not a text, is no state of the run", async () => {
    const { dir } = storyRepo();
    await launch(dir, { implementer: [blocked] }, { job: { leaveOut: ["test"] } });
    for (const change of [(s: Json) => (s.leaveOut = [1]), (s: Json) => (s.leaveOut = "test"), (s: Json) => (s.reviewBase = 7)]) {
      writeFileSync(stateFileOf(dir), readFileSync(stateFileOf(dir), "utf8"));
      edit(dir, change);
      expect(await refused(dir)).toContain("is not the state of run");
      edit(dir, (s) => {
        s.leaveOut = ["test"];
        delete s.reviewBase;
      });
    }
  });
});
