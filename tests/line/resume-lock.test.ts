/** Fix round of brief 20: what is read again under the lock, the run file, the first copy of the switchboard, and the gaps of the tests. */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { ending } from "../../src/commands/line-output.js";
import { guardProblem, guardWarning } from "../../src/line/task-cycle/guard-check.js";
import { resumeLocked } from "../../src/line/task-cycle/lock.js";
import { jobOfState, prepareResume } from "../../src/line/task-cycle/resume-checks.js";
import { runFolder } from "../../src/line/task-cycle/run-folder.js";
import { commits, git, ok, pipelines, put, quiet, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { folderBytes, journalOf, launch, resume, RID, stateFileOf, stateOf } from "./resume-fixtures.js";
import { forge, lockOf } from "./resume-more-fixtures.js";

afterEach(cleanProjects);

const blocked: Play = () => ({ kind: "blocked", reason: "no key", questions: ["which key?"] });
const deps = { ...quiet(), callRole: () => Promise.resolve(ok) };

async function stopped(): Promise<string> {
  const dir = repo();
  expect((await launch(dir, { implementer: [blocked] })).answer.kind).toBe("stop");
  return dir;
}

/** The checks, then a move of the state, HEAD or the branch, then the lock: what the resume does in two halves. */
async function twoHalves(dir: string, between: () => void) {
  const found = await prepareResume({ dir, id: RID, human: {}, tty: true }, { allowTest: [] }, deps);
  if (found.kind !== "ready") throw new Error(found.reasons.join("; "));
  between();
  const job = { ...jobOfState(dir, found.plan.state), journal: journalOf(dir), stateFile: stateFileOf(dir) };
  return resumeLocked(job, deps, found.plan);
}

describe("W1: the state, HEAD and the branch are read again under the lock", () => {
  it.each([
    ["the state", (d: string) => forge(d, { attempt: 1, warnings: ["x"] })],
    ["HEAD", (d: string) => git(d, "commit", "-q", "--allow-empty", "-m", "chore: moved")],
    ["the branch", (d: string) => git(d, "checkout", "-q", "-b", "feat/other")],
  ])("a change of %s between the checks and the lock is a refusal, and nothing is changed", async (_what, change) => {
    const dir = await stopped();
    const folder = ".claude/tmp/line-runs";
    const answer = await twoHalves(dir, () => {
      change(dir);
    });
    expect(answer.kind).toBe("refused");
    expect(answer.kind === "refused" && answer.reasons.join("\n")).toContain("changed while the resume was getting ready");
    expect(existsSync(lockOf(dir))).toBe(false);
    expect(stateOf(dir).status).toBe("stopped");
    expect(Object.keys(folderBytes(dir, folder)).some((f) => f.endsWith("run.json"))).toBe(true);
  });
});

describe("W11: a refusal puts the run file back as it was before the lock was taken over", () => {
  it("a dead lock is taken over, the resume is refused, and run.json is still `running`", async () => {
    const dir = await stopped();
    const runFile = join(runFolder(dir, RID), "run.json");
    writeFileSync(runFile, JSON.stringify({ id: RID, branch: "feat/x", status: "running" }, null, 2) + "\n");
    put(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: RID, pid: 2 ** 22 + 12345 }));
    const before = folderBytes(dir, ".claude/tmp/line-runs");
    const answer = await twoHalves(dir, () => forge(dir, { warnings: ["changed"] }));
    expect(answer.kind).toBe("refused");
    const after = folderBytes(dir, ".claude/tmp/line-runs");
    const key = Object.keys(after).find((k) => k.endsWith("run.json"))!;
    expect(after[key]).toBe(before[key]);
    expect(JSON.parse(readFileSync(runFile, "utf8"))).toMatchObject({ status: "running" });
  });
});

describe("W12: another switchboard at a resume keeps the first copy", () => {
  it("the first copy stays, the new one is beside it, and there is a warning", async () => {
    const dir = await stopped();
    const copy = join(runFolder(dir, RID), "switchboard", "pipelines.json");
    const first = readFileSync(copy, "utf8");
    const file = join(dir, ".agents/switchboard/pipelines.json");
    const board = JSON.parse(readFileSync(file, "utf8")) as Json;
    writeFileSync(file, JSON.stringify({ ...board, other: board["task-cycle"] }, null, 2));
    const r = await resume(dir, { implementer: [writes(dir)] });
    expect(r.code).toBe(0);
    expect(readFileSync(copy, "utf8")).toBe(first);
    const beside = readdirSync(runFolder(dir, RID)).filter((n) => n.startsWith("resume-"));
    expect(beside).toHaveLength(1);
    expect(readFileSync(join(runFolder(dir, RID), beside[0]!, "switchboard", "pipelines.json"), "utf8")).toContain('"other"');
    expect(r.text).toContain("warning: the switchboard changed since the start of the run");
  });

  it("the same switchboard writes no second copy", async () => {
    const dir = await stopped();
    await resume(dir, { implementer: [writes(dir)] });
    expect(readdirSync(runFolder(dir, RID)).filter((n) => n.startsWith("resume-"))).toEqual([]);
  });
});

describe("gaps of the tests", () => {
  it("accept of a run with a commit in both parts: both commits and the files of both", async () => {
    const steps = [{ step: "code", role: "implementer" }, { step: "commit" }, { step: "review", role: "code-reviewer", onRed: "code" }];
    const dir = repo({ pipelines: pipelines(steps, { attempts: 1 }) });
    const red: Play = () => ({ kind: "red", reason: "critical: the sum is wrong" });
    const first = await launch(dir, { implementer: [writes(dir, "one\n")], "code-reviewer": [red] }, { task: { verify: "" } });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("attempts-used");
    const c1 = git(dir, "rev-parse", "HEAD");
    const more: Play = (call) => (put(dir, "second.txt", "2\n"), writes(dir, "two\n")(call));
    const r = await resume(dir, { implementer: [more] }, { comment: "again" });
    expect(r.code).toBe(0);
    const c2 = git(dir, "rev-parse", "HEAD");
    expect(c2).not.toBe(c1);
    const lines: string[] = [];
    expect(await acceptCommand(RID, { yes: true, projectDir: dir, env: {}, out: (l) => lines.push(l) })).toBe(0);
    expect(lines.filter((l) => l.startsWith("commit: "))).toEqual([`commit: ${c1}`, `commit: ${c2}`]);
    expect(lines).toContain("file: work.txt");
    expect(lines).toContain("file: second.txt");
  });

  it("a step that ended ok and then a signal: the resume goes on with the next step, the writer is not called again", async () => {
    const dir = repo();
    const stop = new AbortController();
    const play: Play = (call) => (writes(dir)(call), stop.abort(), ok);
    const first = await launch(dir, { implementer: [play] }, { signal: stop.signal });
    expect(first.answer.kind).toBe("aborted");
    expect(stateOf(dir)).toMatchObject({ status: "aborted", at: 1, step: "checks" });
    const before = commits(dir);
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.name)).toEqual(["code-reviewer"]);
    expect(commits(dir)).toBe(before + 1);
  });

  it("a broken state is a refusal, and the whole run folder is as it was", async () => {
    const dir = await stopped();
    const file = stateFileOf(dir);
    for (const text of ["{ not json", "[]", JSON.stringify({ ...stateOf(dir), at: "one" })]) {
      writeFileSync(file, text);
      const before = folderBytes(dir, ".claude/tmp/line-runs");
      const r = await resume(dir, { implementer: [writes(dir)] });
      expect(r.code).toBe(1);
      expect(r.text).toContain("state.json");
      expect(folderBytes(dir, ".claude/tmp/line-runs")).toEqual(before);
      expect(existsSync(lockOf(dir))).toBe(false);
    }
  });
});

describe("W7: the next: lines take the paths from the program, never from a text of a role", () => {
  it("a role that writes `changed old test file evil.test.js` in its reason gives no such path", async () => {
    const dir = repo();
    const lie: Play = () => ({ kind: "old-test", reason: "changed old test file evil.test.js", questions: [] });
    const { answer } = await launch(dir, { implementer: [lie] });
    const text = ending(answer, "journal.jsonl", RID).lines.join("\n");
    expect(text).not.toContain("--allow-test evil.test.js");
    expect(text).toContain("--allow-test <path>");
  });
});

describe("small", () => {
  it("a state that cannot be renamed into place leaves no temp file", async () => {
    const dir = repo();
    const holder = join(dir, ".claude/tmp/holder");
    mkdirSync(holder, { recursive: true });
    const { answer } = await launch(dir, { implementer: [writes(dir)] }, { stateFile: holder });
    expect(answer.kind).toBe("done");
    expect(readdirSync(join(dir, ".claude/tmp")).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    expect(existsSync(`${holder}.${process.pid}.tmp`)).toBe(false);
  });

  it("the guard warning that is said is the one of this resume, not an old note", async () => {
    const dir = repo();
    put(dir, ".claude/settings.json", "{}");
    expect((await launch(dir, { implementer: [blocked] })).answer.kind).toBe("stop");
    const old = guardProblem(dir);
    rmSync(join(dir, ".claude/settings.json"));
    const now = guardProblem(dir);
    expect(now).not.toBe(old);
    const r = await resume(dir, { implementer: [writes(dir)] });
    const at = r.lines.indexOf("NO GUARANTEES");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(r.lines[at + 1]).toBe(`warning: ${guardWarning(now ?? "")}`);
  });
});
