/**
 * ADR 0016 step P2: `run story --from-plan <stage>` is the runner over the approved plan. It reads SPEC.md and the plan
 * committed on HEAD, copies the plan to the working copy and starts at base-check: no planner step and no planner gate.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { runCommand, type RunOptions } from "../../src/commands/run.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { listRuns } from "../../src/run/core/run-file/store.js";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { makeFakeExecutable, repo, review, impl, sh, text, type Json, type Repo } from "./engine-fixture.js";
import { plan, SPEC_PATH, specMd, STAGE, TASKS_PATH, tasksJson, twoTasksDone, TWO_TASKS } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const PLAN_DOC = "docs/specs/B1/subtasks.json";
const WORK = "release/1.0";
/** The work branch the driver makes in spec flow merge: the stage and the spec's heading. */
const MERGE_BRANCH = "B1-greeting";
/** A pid that is alive, so `.claude/bin/verify` finds the stage through the run (spec flow branch). */
const LIVE = { pid: process.pid };

/** Commits what `run plan` leaves after a merge. */
function commitPlan(r: Repo, files: Record<string, string> = { [SPEC_PATH]: specMd(), [PLAN_DOC]: `${tasksJson(TWO_TASKS)}\n` }): void {
  for (const [path, body] of Object.entries(files)) write(r.dir, path, body);
  git(r.dir, "add", "-A", "docs");
  git(r.dir, "commit", "-q", "-m", "docs(b1): spec and plan");
}

function branchRepo(gates: { test?: string } = {}): Repo {
  const r = repo({ ...gates, extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  return r;
}

const start = (r: Repo, o: { gate?: string[]; stage?: string } = {}): Promise<number> =>
  startRun({ ...r.opts({ ...LIVE, ...(o.gate ? { gate: o.gate } : {}) }), mode: "story", description: "", fromPlan: o.stage ?? STAGE });

const stepNames = (r: Repo): string[] => r.run().steps.map((s) => s.step);

describe("run story --from-plan: the runner over the committed plan", () => {
  it("ADR-0016 P2: spec flow branch reaches accept with no planner call and no planner gate", async () => {
    const r = branchRepo();
    commitPlan(r);
    const head = sh(r.dir, "rev-parse", "HEAD");
    r.script(twoTasksDone());
    expect(await start(r), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:accept");
    expect(run.mode).toBe("story");
    expect(run.fromPlan).toBe(true);
    expect(run.stage).toBe(STAGE);
    expect(run.specApproved).toBe(sh(r.dir, "rev-parse", `HEAD:${SPEC_PATH}`));
    expect(run.branch).toBe(WORK);
    expect(run.baseCommit).toBe(head);
    expect(run.gates).toEqual([]);
    expect(stepNames(r).filter((s) => /^(scout|clarify|spec|plan$|gate:(answers|spec|plan))/.test(s))).toEqual([]);
    expect(stepNames(r)[0]).toBe("base-check");
    expect(stepNames(r)).toEqual(expect.arrayContaining(["review:T1", "review:T2", "commit:T1", "commit:T2", "gate:measure"]));
    // implement and review for each sub-task, and nothing more.
    expect(r.logged()).toHaveLength(4);
    expect(sh(r.dir, "log", "--format=%s", `${head}..HEAD`).split("\n")).toEqual(["fix(b1): add the bye file", "fix(b1): add the hello file"]);
    const working = JSON.parse(readFileSync(join(r.dir, TASKS_PATH), "utf8")) as { tasks: { id: string; passes: boolean }[] };
    expect(working.tasks.map((t) => [t.id, t.passes])).toEqual([["T1", true], ["T2", true]]);
    // The tracked plan is not the working copy: it stays as committed.
    expect(sh(r.dir, "status", "--porcelain", "--", "docs")).toBe("");

    expect(await resumeRun({ ...r.opts({ gate: ["a"], ...LIVE }) }), text(r)).toBe(0);
    expect(r.run().status).toBe("finished");
    expect(r.run().fromPlan).toBe(true);
  });

  it("ADR-0016 P2: spec flow merge makes the work branch from HEAD and reaches accept", async () => {
    const r = repo();
    commitPlan(r);
    const head = sh(r.dir, "rev-parse", "main");
    r.script(twoTasksDone());
    expect(await start(r, { gate: ["a"] }), text(r)).toBe(0);
    expect(r.run().status).toBe("finished");
    expect(r.run().branch).toBe(MERGE_BRANCH);
    expect(r.run().createdBranches).toEqual([MERGE_BRANCH]);
    expect(sh(r.dir, "branch", "--show-current")).toBe(MERGE_BRANCH);
    expect(sh(r.dir, "rev-parse", "main")).toBe(head);
    expect(r.logged()).toHaveLength(4);
  });

  it("ADR-0016 P2: spec flow merge stays on the work branch when it is checked out", async () => {
    const r = repo();
    git(r.dir, "switch", "-q", "-c", MERGE_BRANCH);
    commitPlan(r);
    r.script(twoTasksDone());
    expect(await start(r), text(r)).toBe(3);
    expect(r.run().branch).toBe(MERGE_BRANCH);
    expect(r.run().createdBranches).toEqual([]);
  });

  it("ADR-0016 P2: spec flow merge refuses an existing work branch that is not checked out", async () => {
    const r = repo();
    commitPlan(r);
    git(r.dir, "branch", MERGE_BRANCH);
    expect(await start(r)).toBe(1);
    expect(text(r)).toContain(`Branch ${MERGE_BRANCH} already exists`);
    expect(listRuns(r.dir)).toEqual([]);
  });

  it("ADR-0016 P2: a red review sends the sub-task back, as in a full story", async () => {
    const r = branchRepo();
    commitPlan(r);
    r.script([
      impl({ writes: { "hello.txt": "hi\n" } }),
      review({ quality: "fail" }),
      impl({ writes: { "hello.txt": "hello\n" }, model: "opus" }),
      review(),
      impl({ writes: { "bye.txt": "bye\n" } }),
      review(),
    ]);
    const code = await start(r);
    expect(code, text(r)).toBe(3);
    expect(r.run().tasks.map((t) => t.attempts)).toEqual([2, 1]);
  });

  it("replan2 AC-4: old-name patches and earlier runs' replan patches keep their bytes", async () => {
    const r = branchRepo();
    commitPlan(r);
    const patches = {
      [`.claude/tmp/${STAGE}/replan-1-T3.patch`]: "old-name patch\n",
      ".claude/tmp/runs/r-20000101-000000/replan-1-T3.patch": "earlier run's patch\n",
    };
    for (const [path, body] of Object.entries(patches)) write(r.dir, path, body);
    const oldCopy = `.claude/tmp/${STAGE}/tasks.before-replan.json`;
    write(r.dir, oldCopy, "{}\n");
    r.script(twoTasksDone());
    expect(await start(r), text(r)).toBe(3);
    for (const [path, body] of Object.entries(patches)) expect(readFileSync(join(r.dir, path), "utf8"), path).toBe(body);
    expect(existsSync(join(r.dir, oldCopy))).toBe(false);
  });

  it("ADR-0016 P2: a spec changed mid-run can be replanned", async () => {
    const r = branchRepo();
    commitPlan(r);
    const third: Json = plan({ tasks: [{ id: "T3", ac: ["AC-3"], desc: "create the third file", verify: "test -f third.txt" }] });
    r.script([...twoTasksDone(), third]);
    expect(await start(r), text(r)).toBe(3);
    write(r.dir, SPEC_PATH, `${specMd()}- **AC-3:** WHEN asked, THE SYSTEM SHALL have a third file.\n`);
    expect(await resumeRun({ ...r.opts(LIVE) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    expect(await resumeRun({ ...r.opts(LIVE), answers: ["p add a third file"] }), text(r)).toBe(3);
    expect(r.run().next, text(r)).toBe("gate:plan-approve");
  });
});

describe("run story --from-plan: refusals", () => {
  const cases: [string, Record<string, string>, string][] = [
    ["both files", {}, SPEC_PATH],
    ["the plan", { [SPEC_PATH]: specMd() }, PLAN_DOC],
    ["the spec", { [PLAN_DOC]: tasksJson(TWO_TASKS) }, SPEC_PATH],
  ];

  it.each(cases)("ADR-0016 P2: without %s it exits 1 and says to run run plan first", async (_what, files, missing) => {
    const r = branchRepo();
    if (Object.keys(files).length > 0) commitPlan(r, files);
    expect(await start(r)).toBe(1);
    expect(text(r)).toContain(`${missing} is not committed on HEAD`);
    expect(text(r)).toContain("run plan --stage B1");
    expect(listRuns(r.dir)).toEqual([]);
    expect(existsSync(join(r.dir, TASKS_PATH))).toBe(false);
    expect(r.logged()).toEqual([]);
  });

  it("ADR-0016 P2: a plan that does not cover the spec exits 1", async () => {
    const r = branchRepo();
    commitPlan(r, { [SPEC_PATH]: specMd(), [PLAN_DOC]: tasksJson(TWO_TASKS.slice(0, 1)) });
    expect(await start(r)).toBe(1);
    expect(text(r)).toContain("no task covers AC-2");
    expect(listRuns(r.dir)).toEqual([]);
  });

  it("ADR-0016 P2: a verify that cannot fail exits 1", async () => {
    const r = branchRepo();
    commitPlan(r, { [SPEC_PATH]: specMd(), [PLAN_DOC]: tasksJson(TWO_TASKS.map((t) => ({ ...t, verify: "false || true" }))) });
    expect(await start(r)).toBe(1);
    expect(text(r)).toContain("verify cannot fail");
  });

  it("ADR-0016 P2: a stage id that is not letters then digits exits 1", async () => {
    const r = branchRepo();
    expect(await start(r, { stage: "../B1" })).toBe(1);
    expect(text(r)).toContain("letters then digits");
  });

  const run = async (r: Repo, mode: string | undefined, description: string | undefined, options: RunOptions): Promise<[number, string]> => {
    const out: string[] = [];
    const code = await runCommand(mode, description, options, { projectDir: r.dir, out: (l) => out.push(l) });
    return [code, out.join("\n")];
  };

  it("ADR-0016 P2: the command takes --from-plan with run story alone", async () => {
    const r = branchRepo();
    const only = "--from-plan applies to run story only.";
    expect(await run(r, "task", "x", { fromPlan: STAGE })).toEqual([1, only]);
    expect(await run(r, "plan", "x", { fromPlan: STAGE })).toEqual([1, only]);
    expect(await run(r, undefined, undefined, { fromPlan: STAGE, status: true })).toEqual([1, only]);
    const alone = "--from-plan takes no description and no --stage: the plan names both.";
    expect(await run(r, "story", "x", { fromPlan: STAGE })).toEqual([1, alone]);
    expect(await run(r, "story", undefined, { fromPlan: STAGE, stage: STAGE })).toEqual([1, alone]);
    const [code, out] = await run(r, "story", undefined, { fromPlan: STAGE });
    expect(code).toBe(1);
    expect(out).toContain("run plan --stage B1");
  });

  it("ADR-0016 P2: the help text and the README name --from-plan", () => {
    const read = (p: string): string => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
    expect(read("src/cli.ts")).toContain("--from-plan <stage>");
    expect(read("README.md")).toContain("agent-stack run story --from-plan <stage>");
  });
});
