/**
 * ADR 0016 step P1: `run plan` is the planner alone. It runs the story steps up to gate:plan-approve, writes the
 * approved plan next to the spec, commits both as `docs(<stage>): spec and plan` and finishes.
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { runCommand } from "../../src/commands/run.js";
import { resumeRun, startRun, statusRun } from "../../src/run/flows/runner/index.js";
import { statsRun } from "../../src/run/reports/stats/run.js";
import { runDir, writeRun } from "../../src/run/core/run-file/store.js";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { makeFakeExecutable, repo, sh, text, type Json, type Repo } from "./engine-fixture.js";
import {
  clarify,
  mergeSpec,
  plan,
  scout,
  spec,
  SPEC_PATH,
  specMd,
  STAGE,
  TASK_DESC,
  TASKS_PATH,
  TWO_TASKS,
  WORK_BRANCH,
} from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const PLAN_DOC = "docs/specs/B1/subtasks.json";
const HEADER = "docs(b1): spec and plan";
const WORK = "release/1.0";
/** A pid that is alive, so `.claude/bin/verify` finds the stage through the run (spec flow branch). */
const LIVE = { pid: process.pid };

function branchRepo(gates: { test?: string } = {}): Repo {
  const r = repo({ ...gates, extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  return r;
}

/** `run plan` up to the first spec gate (exit 3): scout, clarify, answers, spec. */
async function startPlan(r: Repo, after: Json[] = [plan()]): Promise<void> {
  r.script([scout(), clarify(), spec(), ...after]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "plan", description: TASK_DESC }), text(r)).toBe(3);
}

/** Spec flow branch: approve the spec, so the run waits at gate:plan-approve. */
async function toPlanGate(r: Repo, after: Json[] = [plan()]): Promise<void> {
  await startPlan(r, after);
  expect(await resumeRun({ ...r.opts({ gate: ["a"], ...LIVE }) }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:plan-approve");
}

const approve = (r: Repo): Promise<number> => resumeRun({ ...r.opts({ gate: ["a"], ...LIVE }) });
const subjects = (r: Repo, range: string): string[] => sh(r.dir, "log", "--format=%s", range).split("\n").filter((l) => l !== "");
const filesOfHead = (r: Repo): string[] => sh(r.dir, "show", "--name-only", "--format=", "HEAD").split("\n").sort();
const roles = (r: Repo): number => r.logged().length;

describe("run plan: the whole path", () => {
  it("ADR-0016 P1: spec flow branch ends finished with SPEC.md and the plan in one commit and no task cycle", async () => {
    // A red test command: a base check would stop the run.
    const r = branchRepo({ test: "false" });
    await toPlanGate(r);
    expect(await approve(r), text(r)).toBe(0);
    const run = r.run();
    expect(run.status).toBe("finished");
    expect(run.mode).toBe("plan");
    expect(subjects(r, `main..${WORK}`)).toEqual([HEADER]);
    expect(filesOfHead(r)).toEqual([SPEC_PATH, PLAN_DOC].sort());
    expect(sh(r.dir, "status", "--porcelain", "--untracked-files=all", "--", "docs")).toBe("");
    const committed = JSON.parse(sh(r.dir, "show", `HEAD:${PLAN_DOC}`)) as { tasks: { id: string }[] };
    expect(committed.tasks.map((t) => t.id)).toEqual(TWO_TASKS.map((t) => t.id));
    expect(sh(r.dir, "show", `HEAD:${PLAN_DOC}`)).toBe(readFileSync(join(r.dir, TASKS_PATH), "utf8").trim());
    expect(run.tasks).toEqual([]);
    expect(run.steps.map((s) => s.step).filter((s) => /^(base-check|implement|checks|review|related|commit|gate:measure|gate:accept)/.test(s))).toEqual([]);
    // scout, clarify, spec, plan and nothing more.
    expect(roles(r)).toBe(4);
    expect(text(r)).toContain(HEADER);
    expect(existsSync(join(r.dir, ".claude/tmp/runs/lock"))).toBe(false);
  });

  it("ADR-0016 P1: spec flow merge keeps gate:spec-merge and commits the plan next to the merged spec", async () => {
    const r = repo();
    await startPlan(r);
    expect(r.run().next).toBe("gate:spec-merge");
    mergeSpec(r);
    const merged = sh(r.dir, "rev-parse", "main");
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:plan-approve");
    expect(await approve(r), text(r)).toBe(0);
    expect(r.run().status).toBe("finished");
    expect(sh(r.dir, "branch", "--show-current")).toBe(WORK_BRANCH);
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(HEADER);
    // The merged spec is the base's history: it is not rewritten.
    expect(sh(r.dir, "rev-parse", "HEAD~1")).toBe(merged);
    expect(filesOfHead(r)).toEqual([PLAN_DOC]);
    expect(sh(r.dir, "show", `HEAD:${SPEC_PATH}`)).toBe(specMd().trim());
    expect(r.run().tasks).toEqual([]);
    expect(roles(r)).toBe(4);
  });

  it("ADR-0016 P1: a rejected and redone spec still ends in one commit; older commits of the branch stay", async () => {
    const r = branchRepo();
    write(r.dir, "notes.md", "notes\n");
    git(r.dir, "add", "notes.md");
    git(r.dir, "commit", "-q", "-m", "docs(b1): notes");
    const before = sh(r.dir, "rev-parse", "HEAD");
    const again = spec({ writes: { [SPEC_PATH]: `${specMd()}\nOne more line.\n` } });
    await startPlan(r, [again, plan()]);
    expect(await resumeRun({ ...r.opts({ gate: ["r say who greets"], ...LIVE }) }), text(r)).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: ["a"], ...LIVE }) }), text(r)).toBe(3);
    expect(await approve(r), text(r)).toBe(0);
    expect(subjects(r, `${before}..HEAD`)).toEqual([HEADER]);
    expect(filesOfHead(r)).toEqual([SPEC_PATH, PLAN_DOC].sort());
    expect(sh(r.dir, "show", `HEAD:${SPEC_PATH}`)).toContain("One more line.");
  });

  it("ADR-0016 P1: a spec commit that is already on a remote is not rewritten", async () => {
    const r = branchRepo();
    await toPlanGate(r);
    const pushed = sh(r.dir, "rev-parse", "HEAD");
    git(r.dir, "update-ref", `refs/remotes/origin/${WORK}`, pushed);
    expect(await approve(r), text(r)).toBe(0);
    expect(sh(r.dir, "rev-parse", "HEAD~1")).toBe(pushed);
    expect(filesOfHead(r)).toEqual([PLAN_DOC]);
  });

  it("ADR-0016 P1: a kill after the commit, then --resume, makes no second commit for a plan file that ends with a newline", async () => {
    const r = branchRepo();
    await toPlanGate(r);
    const planFile = join(r.dir, TASKS_PATH);
    writeFileSync(planFile, `${readFileSync(planFile, "utf8").trimEnd()}\n`);
    // The edit rebuilds the card; the run file of this moment is what a kill during the approve leaves behind.
    expect(await resumeRun({ ...r.opts({ gate: [""], ...LIVE }) }), text(r)).toBe(3);
    const atGate = r.run();
    expect(await approve(r), text(r)).toBe(0);
    const moves = sh(r.dir, "reflog", "--format=%H %gs");
    writeRun(r.dir, atGate);
    // A killed driver leaves its lock, with a pid that is gone (above pid_max on macOS and Linux).
    write(r.dir, ".claude/tmp/runs/lock", JSON.stringify({ id: atGate.id, pid: 2 ** 22 + 12345 }));

    expect(await approve(r), text(r)).toBe(0);
    expect(r.run().status).toBe("finished");
    // No new reflog entry: HEAD was neither reset nor committed on (a rebuilt commit could keep its sha).
    expect(sh(r.dir, "reflog", "--format=%H %gs")).toBe(moves);
    expect(subjects(r, `main..${WORK}`)).toEqual([HEADER]);
    expect(readFileSync(join(r.dir, PLAN_DOC), "utf8").endsWith("}\n")).toBe(true);
  });

  it("ADR-0016 P1: a refused commit keeps the spec commit and the waiting gate; a new approve finishes", async () => {
    const r = branchRepo();
    await toPlanGate(r);
    const head = sh(r.dir, "rev-parse", "HEAD");
    const hook = join(r.dir, ".git/hooks/commit-msg");
    writeFileSync(hook, '#!/bin/sh\necho "no commits today"\nexit 1\n');
    chmodSync(hook, 0o755);
    expect(await resumeRun({ ...r.opts(LIVE), answers: ["a"] })).toBe(1);
    expect(text(r)).toContain("no commits today");
    expect(r.run().status).toBe("waiting");
    expect(r.run().next).toBe("gate:plan-approve");
    expect(r.run().gates.filter((g) => g.gate === "gate:plan-approve")).toEqual([]);
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    expect(existsSync(join(r.dir, PLAN_DOC))).toBe(false);
    expect(sh(r.dir, "status", "--porcelain", "--untracked-files=all", "--", "docs")).toBe("");
    writeFileSync(hook, "#!/bin/sh\nexit 0\n");
    expect(await resumeRun({ ...r.opts(LIVE), answers: ["a"] }), text(r)).toBe(0);
    expect(subjects(r, `main..${WORK}`)).toEqual([HEADER]);
  });
});

describe("run plan: the gates are those of a story run", () => {
  it("ADR-0016 P1: the plan card marks a verify that is green on the base tree, also in spec flow branch", async () => {
    const r = branchRepo();
    await toPlanGate(r, [plan({ tasks: TWO_TASKS.map((t) => ({ ...t, verify: "true" })) })]);
    expect(r.run().card?.facts.join("\n")).toContain("already green on the base tree");
  });

  it("ADR-0016 P1: cancel at gate:plan-approve writes no plan file and makes no commit", async () => {
    const r = branchRepo();
    await toPlanGate(r);
    const head = sh(r.dir, "rev-parse", "HEAD");
    expect(await resumeRun({ ...r.opts({ gate: ["c"], ...LIVE }) }), text(r)).toBe(0);
    expect(r.run().status).toBe("cancelled");
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    expect(existsSync(join(r.dir, PLAN_DOC))).toBe(false);
  });

  it("ADR-0016 P1: a spec changed while gate:plan-approve waits goes back to gate:spec-approve", async () => {
    const r = branchRepo();
    await toPlanGate(r);
    write(r.dir, SPEC_PATH, `${specMd()}\nedit\n`);
    expect(await resumeRun({ ...r.opts(LIVE) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    expect(r.run().returnTo).toBe("gate:plan-approve");
  });

  it("ADR-0016 P1: the epic answer names run plan for each part", async () => {
    const r = repo();
    r.script([scout(), clarify({ size: "epic", split: [{ id: "B2", goal: "Add the parser" }] })]);
    expect(await startRun({ ...r.opts({ gate: ["", ""] }), mode: "plan", description: TASK_DESC }), text(r)).toBe(0);
    expect(text(r)).toContain("agent-stack run plan --stage B2 'Add the parser'");
  });
});

describe("run plan: the mode apart from story", () => {
  it("ADR-0016 P1: the run file, --status and --stats say plan", async () => {
    const r = branchRepo();
    await toPlanGate(r);
    expect(await approve(r), text(r)).toBe(0);
    const file = JSON.parse(readFileSync(join(runDir(r.dir, r.run().id), "run.json"), "utf8")) as Record<string, unknown>;
    expect(file["mode"]).toBe("plan");
    expect(file["names"]).toBe("jira");
    expect(r.run().estimateSec).toBeNull();

    r.out.length = 0;
    expect(await statusRun({ ...r.opts(), id: r.run().id })).toBe(0);
    expect(text(r)).toContain("plan mode");

    r.out.length = 0;
    expect(await statsRun({ ...r.opts(), json: false })).toBe(0);
    expect(text(r)).toContain("driver SLO · plan · 1 run");
    expect(text(r)).toContain("driver SLO · story · no runs in the window");

    r.out.length = 0;
    expect(await statsRun({ ...r.opts(), json: true })).toBe(0);
    const stats = JSON.parse(text(r)) as { runs: { mode: string }[]; slo: { modes: Record<string, { runs: number }> } };
    expect(stats.runs.map((x) => x.mode)).toEqual(["plan"]);
    expect(stats.slo.modes["plan"]?.runs).toBe(1);
    expect(stats.slo.modes["story"]?.runs).toBe(0);
  });

  it("ADR-0016 P1: the command takes plan with --stage and refuses --cell", async () => {
    const r = repo({ extra: { specFlow: "branch" } });
    const out: string[] = [];
    const io = { projectDir: r.dir, out: (l: string) => out.push(l) };
    expect(await runCommand("plan", TASK_DESC, { cell: "L·low" }, io)).toBe(1);
    expect(out).toEqual(["--cell applies to run task only."]);
    out.length = 0;
    // The base branch in spec flow branch refuses the start, so no model is called: the mode and --stage passed.
    expect(await runCommand("plan", TASK_DESC, { stage: STAGE }, io)).toBe(1);
    expect(out.join("\n")).toContain("git switch -c");
  });

  it("ADR-0016 P1: the help text and the README name run plan", () => {
    const read = (p: string): string => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
    const cli = read("src/cli.ts");
    expect(cli).toContain("run task|plan|story");
    expect(cli).toContain("plan (a spec and a plan, no code)");
    expect(read("README.md")).toContain("agent-stack run plan [--stage <id>]");
  });
});

describe("run story is unchanged", () => {
  it("ADR-0016 P1: an approved story plan goes on to base-check and writes no plan next to the spec", async () => {
    const r = repo({ test: "false", extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", WORK);
    r.script([scout(), clarify(), spec(), plan()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: ["a"], ...LIVE }) }), text(r)).toBe(3);
    // The red base stops the story at base-check.
    expect(await approve(r)).toBe(1);
    expect(r.run().next).toBe("base-check");
    expect(r.run().tasks.map((t) => t.id)).toEqual(["T1", "T2"]);
    expect(existsSync(join(r.dir, PLAN_DOC))).toBe(false);
    expect(subjects(r, `main..${WORK}`)).toEqual(["docs(b1): spec — Add a greeting"]);
  });
});
