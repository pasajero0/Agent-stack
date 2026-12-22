/**
 * Spec flow in the hooks (0.4.6): gates-lib's SPEC_FLOWS holds the specFlow enum of gates.schema.json, and
 * spec-gate in flow `branch` reads the spec from this branch. Spec: docs/specs/v04/SPEC.md, AC-83, AC-89.
 */
import { afterAll, describe, expect, it } from "vitest";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, deployHarness, edit, git, patchGates, runHook, write } from "./fixture.js";

afterAll(cleanupProjects);

const RUN = "r-20261123-120000";
const LIVE = process.pid;
const SPEC = "docs/specs/B1/SPEC.md";
const TASKS = ".claude/tmp/B1/subtasks.json";

/** A repo with the harness in flow `branch`, an initial commit on main, and work on `branch`. */
function repo(branch: string, flow: string = "branch"): string {
  const dir = deployHarness();
  patchGates(dir, { specFlow: flow, codeBy: "anyone" });
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# demo\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", branch);
  return dir;
}

/** The spec committed on the current branch, and the plan written, as a run in flow branch leaves them. */
function specAndPlan(dir: string): void {
  write(dir, SPEC, "# B1\n\n- **AC-1:** WHEN x, THE SYSTEM SHALL y.\n");
  git(dir, "add", SPEC);
  git(dir, "commit", "-q", "-m", "docs(b1): spec — greeting");
  write(dir, TASKS, JSON.stringify({ stage: "B1", tasks: [] }));
}

/** A live story run of stage B1 on `branch`, named by AGENT_STACK_RUN. */
function liveStoryRun(dir: string, branch: string): void {
  write(dir, `.claude/tmp/runs/${RUN}/run.json`, JSON.stringify({ id: RUN, mode: "story", names: "jira", status: "running", next: "implement:T1", branch, stage: "B1" }));
  write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: RUN, pid: LIVE }));
}

const ENV = { AGENT_STACK_RUN: RUN };
const NO_ENV = { AGENT_STACK_RUN: "" };
const codeEdit = (dir: string) => edit(join(dir, "src/app.ts"));

describe("spec flow: one list of names (AC-83)", () => {
  it("v04 AC-83: gates-lib's SPEC_FLOWS is the specFlow enum of gates.schema.json, in the same order", () => {
    const lib = readFileSync(join(__dirname, "../../templates/claude/hooks/gates-lib.sh"), "utf8");
    const m = /^SPEC_FLOWS="([^"]*)"$/m.exec(lib);
    const schema = JSON.parse(readFileSync(join(__dirname, "../../templates/claude/gates.schema.json"), "utf8")) as {
      properties: { specFlow: { enum: string[] } };
    };
    expect(m?.[1]?.split(" ")).toEqual(schema.properties.specFlow.enum);
  });

  it("v04 AC-83: spec-gate denies a code edit under an unknown flow and names the allowed ones", () => {
    const dir = repo("B1-greeting", "brnach");
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("specFlow");
    expect(r.stderr).toContain("merge branch");
  });
});

/** The session-start output of `dir` on a fresh start. */
function start(dir: string) {
  return runHook(dir, "session-start-context.sh", { session_id: "t", cwd: dir, source: "startup" });
}
const SPEC_ON_BRANCH =
  "📋 Active stage: B1 — spec committed on this branch, no subtasks.json yet. Next: /plan B1 (code is closed until then).";
const NO_SPEC_ON_BRANCH =
  "📋 Active stage: B1 — no spec committed on this branch yet. Next: /spec B1, commit it, then the human approves it (gate:spec-approve).";

describe("spec flow: session-start hint (flow1)", () => {
  it("flow1 AC-1: flow branch, spec only on HEAD, none on main: prints the spec-committed line", () => {
    const dir = repo("B1-greeting");
    specAndPlan(dir);
    rmSync(join(dir, TASKS));
    const r = start(dir);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain(SPEC_ON_BRANCH);
    expect(r.stdout).not.toContain("no merged spec");
  });

  it("flow1 AC-1: with specGate off the line ends 'Next: /plan B1.'", () => {
    const dir = repo("B1-greeting");
    patchGates(dir, { specGate: "off" });
    specAndPlan(dir);
    rmSync(join(dir, TASKS));
    const r = start(dir);
    expect(r.stdout).toContain("spec committed on this branch, no subtasks.json yet. Next: /plan B1.\n");
    expect(r.stdout).not.toContain("code is closed until then");
  });

  it("flow1 AC-2: flow branch, no spec on HEAD: prints the no-spec line without merge or MR", () => {
    const dir = repo("B1-greeting");
    const r = start(dir);
    expect(r.stdout).toContain(NO_SPEC_ON_BRANCH);
    const line = r.stdout.split("\n").find((l) => l.includes("Active stage")) ?? "";
    expect(line).not.toContain("merge");
    expect(line).not.toContain("MR");
  });

  it("flow1 AC-3: flow merge, spec on HEAD only: prints the no-merged-spec line", () => {
    const dir = repo("B1-greeting", "merge");
    specAndPlan(dir);
    rmSync(join(dir, TASKS));
    const r = start(dir);
    expect(r.stdout).toContain(
      "📋 Active stage: B1 — no merged spec yet. Next: /spec B1, then a human merges its MR."
    );
  });

  it("flow1 AC-4: an unknown flow prints the unknown-flow line once, no Next line, and exits 0", () => {
    const dir = repo("B1-greeting", "brnach");
    const r = start(dir);
    const msg = '📋 Active stage: B1 — gates.json → specFlow "brnach" is not a spec flow; use one of: merge branch.';
    expect(r.code).toBe(0);
    expect(r.stdout.split(msg).length - 1).toBe(1);
    expect(r.stdout).not.toContain("Next:");
    expect(r.stdout).toContain("## Session context");
  });

  it("flow1 AC-5: flow branch with a base branch that does not exist prints no base branch warning", () => {
    const dir = repo("B1-greeting");
    patchGates(dir, { baseBranch: "nope" });
    let r = start(dir);
    expect(r.stdout).not.toContain("base branch");
    expect(r.stdout).toContain(NO_SPEC_ON_BRANCH);
    specAndPlan(dir);
    rmSync(join(dir, TASKS));
    r = start(dir);
    expect(r.stdout).not.toContain("base branch");
    expect(r.stdout).toContain(SPEC_ON_BRANCH);
  });

  it("flow1 AC-6: flow branch, spec on main but not on HEAD: prints the no-spec line, not 'merge or rebase'", () => {
    const dir = repo("B1-greeting");
    git(dir, "checkout", "-q", "main");
    write(dir, SPEC, "# B1\n");
    git(dir, "add", SPEC);
    git(dir, "commit", "-q", "-m", "docs(b1): spec");
    git(dir, "checkout", "-q", "B1-greeting");
    const r = start(dir);
    expect(r.stdout).toContain(NO_SPEC_ON_BRANCH);
    expect(r.stdout).not.toContain("merge or rebase");
  });
});

describe("spec flow branch: spec-gate (AC-89)", () => {
  it("v04 AC-89: a spec committed on this branch and a plan open code edits, with no spec on main", () => {
    const dir = repo("B1-greeting");
    specAndPlan(dir);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV).code).toBe(0);
  });

  it("v04 AC-89: the stage of the live story run comes first, so a branch like v2-login is not stage v2", () => {
    const dir = repo("v2-login");
    specAndPlan(dir);
    // Without the run, the branch name gives stage v2, which has no spec.
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV).code).toBe(2);
    liveStoryRun(dir, "v2-login");
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), ENV).code).toBe(0);
  });

  it("v04 AC-89: on a branch with no stage in its name, the live story run gives the stage", () => {
    const dir = repo("release/1.0");
    specAndPlan(dir);
    liveStoryRun(dir, "release/1.0");
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), ENV).code).toBe(0);
  });

  it("v04 AC-89: a spec not committed on this branch is denied", () => {
    const dir = repo("B1-greeting");
    write(dir, TASKS, JSON.stringify({ stage: "B1", tasks: [] }));
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("not committed on this branch");
  });

  it("v04 AC-89: uncommitted spec edits close code edits", () => {
    const dir = repo("B1-greeting");
    specAndPlan(dir);
    write(dir, SPEC, "# B1\n\n- **AC-1:** WHEN x, THE SYSTEM SHALL z.\n");
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("uncommitted changes");
  });

  it("v04 AC-89: the plan check holds", () => {
    const dir = repo("B1-greeting");
    write(dir, SPEC, "# B1\n");
    git(dir, "add", SPEC);
    git(dir, "commit", "-q", "-m", "docs(b1): spec — greeting");
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("no task list yet");
  });

  it("v04 AC-89: with no stage found, it behaves as in flow merge", () => {
    const dir = repo("release/1.0");
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("not on a stage branch");
  });

  it("v04 AC-89: in flow merge the same branch still needs the spec merged into main", () => {
    const dir = repo("B1-greeting", "merge");
    specAndPlan(dir);
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("not merged");
  });
});
