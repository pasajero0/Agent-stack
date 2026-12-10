import { afterAll, describe, expect, it } from "vitest";
import { mkdirSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  cleanupProjects,
  deployHarness,
  edit,
  git,
  patchGates,
  readTool,
  runHook,
  write,
  writeTool,
} from "./fixture.js";

afterAll(cleanupProjects);

const RUN = "r-20261118-120000";
const OTHER = "r-20261118-130000";
const LIVE = process.pid;
const DEAD = 2 ** 22 + 12345; // above pid_max on macOS (99998) and Linux (at most 2^22): never a live process

interface RunFixture {
  id?: string;
  mode?: unknown;
  status?: string;
  branch?: string;
  stage?: string;
  names?: unknown;
}

/** A git repo with the harness, an initial commit on main, and work on `branch`. */
function repo(branch: string): string {
  const dir = deployHarness();
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# demo\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", branch);
  return dir;
}

/** What the driver writes: the run file in the run folder. */
function writeRun(dir: string, run: RunFixture): void {
  const id = run.id ?? RUN;
  write(
    dir,
    `.claude/tmp/runs/${id}/run.json`,
    JSON.stringify({ id, mode: "task", names: "jira", status: "running", next: "implement", branch: "fix/login", ...run })
  );
}

/** A run file as 0.6.8 wrote it: no names field (JSON drops the undefined), with the old word for one change. */
const LEGACY_ONE_CHANGE = { mode: "quick", names: undefined };

/** What the driver writes: the lock, as src/run/core/run-file/store.ts acquireLock does. */
function writeLock(dir: string, id: string, pid: unknown): void {
  write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id, pid }));
}

const env = (id: string) => ({ AGENT_STACK_RUN: id });
const NO_ENV = { AGENT_STACK_RUN: "" };
const codeEdit = (dir: string) => edit(join(dir, "src/app.ts"));

/** repo() with "codeBy": "anyone", so a later spec-gate check answers, not the codeBy check (drive1). */
function anyoneRepo(branch: string): string {
  const dir = repo(branch);
  patchGates(dir, { codeBy: "anyone" });
  return dir;
}

describe("spec-gate: task-run bypass", () => {
  // These tests check the task-run bypass and the stage checks after it, not codeBy.
  const repo = anyoneRepo;

  it("v04 AC-26: a live task run on the current branch may edit code without a stage spec or plan", () => {
    const dir = repo("fix/login");
    writeRun(dir, {});
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(0);
  });

  it("v04 AC-26: a legacy run file of one change, without names, still gets the bypass", () => {
    const dir = repo("fix/login");
    writeRun(dir, LEGACY_ONE_CHANGE);
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(0);
  });

  it("v04 AC-26: the bypass comes before the stage checks", () => {
    // A stage branch whose spec is not merged and has no subtasks.json: blocked without the driver.
    const dir = repo("A0-fix");
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV).stderr).toContain("not merged");
    writeRun(dir, { branch: "A0-fix" });
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(0);
  });

  it("v04 AC-26: without AGENT_STACK_RUN there is no bypass", () => {
    const dir = repo("fix/login");
    writeRun(dir, {});
    writeLock(dir, RUN, LIVE);
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("not on a stage branch");
  });

  it.each(["r-2026111-120000", "r-20261118-120000x", "x-20261118-120000", "../r-20261118-120000", "r-20261118-120000\n"])(
    "v04 AC-26: a malformed run id opens nothing, even with matching files: %j",
    (id) => {
      const dir = repo("fix/login");
      const clean = id.replace(/[^A-Za-z0-9-]/g, "") || "bad";
      writeRun(dir, { id: clean });
      writeLock(dir, id, LIVE);
      expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(id)).code).toBe(2);
    }
  );

  it("v04 AC-26: a dead driver pid opens nothing (interrupted run)", () => {
    const dir = repo("fix/login");
    writeRun(dir, {});
    writeLock(dir, RUN, DEAD);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
  });

  it.each([0, -1, "123", 1.5, null])("v04 AC-26: a lock pid that is not a positive integer opens nothing: %j", (pid) => {
    // kill -0 0 and kill -0 -1 succeed in bash (process group / all processes): they must never count as live.
    const dir = repo("fix/login");
    writeRun(dir, {});
    writeLock(dir, RUN, pid);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
  });

  it("v04 AC-26: a run on another branch opens nothing", () => {
    const dir = repo("fix/login");
    writeRun(dir, { branch: "fix/other" });
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
  });

  it("v04 AC-26: a detached HEAD opens nothing", () => {
    const dir = repo("fix/login");
    git(dir, "checkout", "-q", "--detach");
    writeRun(dir, {});
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
  });

  it.each(["waiting", "interrupted", "done", "cancelled"])("v04 AC-26: a run with status %s opens nothing", (status) => {
    const dir = repo("fix/login");
    writeRun(dir, { status });
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
  });

  it("v04 AC-26: a story run does not bypass spec-gate", () => {
    const dir = repo("fix/login");
    writeRun(dir, { mode: "story" });
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
  });

  it("v04 AC-26: a lock naming another run opens nothing", () => {
    const dir = repo("fix/login");
    writeRun(dir, {});
    writeRun(dir, { id: OTHER });
    writeLock(dir, OTHER, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
  });

  it("v04 AC-26: no lock, or no run file, opens nothing", () => {
    const noLock = repo("fix/login");
    writeRun(noLock, {});
    expect(runHook(noLock, "spec-gate.sh", codeEdit(noLock), env(RUN)).code).toBe(2);
    const noRun = repo("fix/login");
    writeLock(noRun, RUN, LIVE);
    expect(runHook(noRun, "spec-gate.sh", codeEdit(noRun), env(RUN)).code).toBe(2);
  });
});

describe("spec-gate: run files with Jira mode names (names1)", () => {
  /** v2-login with B1's spec committed on the branch and its plan written, in spec flow branch. */
  function stageRepo(): string {
    const dir = anyoneRepo("v2-login");
    patchGates(dir, { specFlow: "branch" });
    write(dir, "docs/specs/B1/SPEC.md", "# spec\n\n- **AC-1:** THE SYSTEM SHALL exist.\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "docs(B1): spec");
    write(dir, ".claude/tmp/B1/subtasks.json", JSON.stringify({ stage: "B1", tasks: [{ id: "T1", passes: false }] }));
    return dir;
  }

  it("names1 AC-1: a live jira task run gets the task bypass", () => {
    const dir = anyoneRepo("fix/login");
    writeRun(dir, { mode: "task", names: "jira" });
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(0);
  });

  it("names1 AC-2: spec flow branch, a jira story run takes its stage B1 on v2-login", () => {
    const dir = stageRepo();
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV).code).toBe(2);
    writeRun(dir, { mode: "story", names: "jira", branch: "v2-login", stage: "B1" });
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(0);
  });

  it.each(["task", "story"])("names1 AC-3: codeBy driver passes for a live jira run of mode %s", (mode) => {
    const dir = repo("fix/login");
    patchGates(dir, { codeBy: "driver", specGate: "off" });
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV).stderr).toContain("only the driver edits code");
    writeRun(dir, { mode, names: "jira" });
    writeLock(dir, RUN, LIVE);
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN));
    expect(r.code).toBe(0);
    expect(r.stderr).not.toContain("only the driver edits code");
  });

  it("names1 AC-5: a jira story run gets no task bypass", () => {
    const dir = anyoneRepo("fix/login");
    writeRun(dir, { mode: "story", names: "jira" });
    writeLock(dir, RUN, LIVE);
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN));
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("not on a stage branch");
  });

  it("ADR-0016 P1: a jira plan run matches the hook word task: it takes its stage B1 on v2-login", () => {
    const dir = stageRepo();
    writeRun(dir, { mode: "plan", names: "jira", branch: "v2-login", stage: "B1" });
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(0);
  });

  it("ADR-0016 P1: a jira plan run does not match the hook word quick: no task bypass", () => {
    const dir = anyoneRepo("fix/login");
    writeRun(dir, { mode: "plan", names: "jira" });
    writeLock(dir, RUN, LIVE);
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN));
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("not on a stage branch");
  });

  it("names1 AC-6: a jira run of mode quick does not take the run stage", () => {
    const dir = stageRepo();
    writeRun(dir, { mode: "quick", names: "jira", branch: "v2-login", stage: "B1" });
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
  });

  it("names1 AC-5: an unknown names value fails every mode check", () => {
    for (const names of ["other", null]) {
      const dir = anyoneRepo("fix/login");
      writeRun(dir, { mode: "quick", names: names as unknown });
      writeLock(dir, RUN, LIVE);
      expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
    }
  });

  it.each([
    ["task", { status: "waiting" }],
    ["story", { status: "done" }],
    ["task", { branch: "fix/other" }],
    ["story", { branch: "fix/other" }],
  ])("names1 AC-4: a jira %s run that is not live here, codeBy driver blocks (%j)", (mode, extra) => {
    const dir = repo("fix/login");
    patchGates(dir, { codeBy: "driver", specGate: "off" });
    writeRun(dir, { mode, names: "jira", ...extra });
    writeLock(dir, RUN, LIVE);
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN));
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("only the driver edits code");
  });

  it.each(["other", null, 1])("names1 AC-7: names %j gives no task bypass for quick or task", (names) => {
    for (const mode of ["quick", "task"]) {
      const dir = anyoneRepo("fix/login");
      writeRun(dir, { mode, names });
      writeLock(dir, RUN, LIVE);
      expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
    }
  });

  it.each(["other", null, 1])("names1 AC-7: names %j gives no run stage for task or story", (names) => {
    for (const mode of ["task", "story"]) {
      const dir = stageRepo();
      writeRun(dir, { mode, names, branch: "v2-login", stage: "B1" });
      writeLock(dir, RUN, LIVE);
      expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
    }
  });

  it.each(["other", null, 1])("names1 AC-7: names %j still passes the codeBy check", (names) => {
    for (const mode of ["task", "story"]) {
      const dir = repo("fix/login");
      patchGates(dir, { codeBy: "driver", specGate: "off" });
      writeRun(dir, { mode, names });
      writeLock(dir, RUN, LIVE);
      const r = runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN));
      expect(r.code).toBe(0);
      expect(r.stderr).not.toContain("only the driver edits code");
    }
  });

  it.each([undefined, null, 1])("names1 AC-8: mode %j matches no mode check, with and without names jira", (mode) => {
    for (const names of [undefined, "jira"]) {
      const dir = anyoneRepo("fix/login");
      writeRun(dir, { mode, names });
      writeLock(dir, RUN, LIVE);
      expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
    }
  });
});

describe("guard-file: run folder", () => {
  const dir = deployHarness();

  it.each([
    ".claude/tmp/runs/lock",
    `.claude/tmp/runs/${RUN}/run.json`,
    `.claude/tmp/runs/${RUN}/calls/1-implement.json`,
    `.Claude/TMP/Runs/${RUN}/run.json`,
    `src/../.claude/tmp/runs/lock`,
    `.claude/./tmp//runs/lock`,
  ])("v04 AC-27: blocks Edit and Write to %s", (rel) => {
    for (const input of [edit(join(dir, rel)), writeTool(join(dir, rel), "{}")]) {
      const r = runHook(dir, "guard-file.sh", input);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain("only the driver");
    }
  });

  it("v04 AC-27: blocks even while a driver run is live", () => {
    const live = repo("fix/login");
    writeRun(live, {});
    writeLock(live, RUN, LIVE);
    expect(runHook(live, "guard-file.sh", writeTool(join(live, ".claude/tmp/runs/lock"), "{}"), env(RUN)).code).toBe(2);
  });

  it("Q1 AC-7: a role may write the two spec review files in the stage folder, and still not in the run folder", () => {
    for (const f of ["spec-findings.md", "spec-excerpts.md"]) {
      expect(runHook(dir, "guard-file.sh", writeTool(join(dir, `.claude/tmp/A0/${f}`), "x")).code).toBe(0);
      expect(runHook(dir, "guard-file.sh", writeTool(join(dir, `.claude/tmp/runs/${RUN}/${f}`), "x")).code).toBe(2);
    }
  });

  it("v04 AC-27: reading the run folder, and writing next to it, stay allowed", () => {
    expect(runHook(dir, "guard-file.sh", readTool(join(dir, `.claude/tmp/runs/${RUN}/run.json`))).code).toBe(0);
    for (const rel of [".claude/tmp/A0/notes.md", ".claude/tmp/runs.md", ".claude/tmp/runsheet/x.md"]) {
      expect(runHook(dir, "guard-file.sh", writeTool(join(dir, rel))).code).toBe(0);
    }
  });
});

describe("guard-file: symlinks are followed", () => {
  /** A link at `rel` pointing at `target` (as written: relative to the link's folder, or absolute). */
  function link(dir: string, rel: string, target: string): string {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    symlinkSync(target, full);
    return full;
  }

  it.each([
    ["notes/l.json", "../.claude/tmp/runs/lock", "only the driver"],
    ["notes/h.sh", "../.claude/hooks/x.sh", "enforcement layer"],
    ["notes/s.json", "../.claude/settings.json", "enforcement layer"],
    ["notes/b", "../.claude/bin/verify", "enforcement layer"],
  ])("v04 AC-27: a Write or Edit through %s -> %s is blocked", (rel, target, why) => {
    const dir = deployHarness();
    const path = link(dir, rel, target);
    for (const input of [edit(path), writeTool(path, "{}")]) {
      const r = runHook(dir, "guard-file.sh", input);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain(why);
    }
  });

  it("v04 AC-27: a chain of links, an absolute target and a link reached through ../ are followed", () => {
    const dir = deployHarness();
    link(dir, "notes/b.json", join(dir, ".claude/tmp/runs/lock"));
    link(dir, "notes/a.json", "b.json");
    for (const p of [join(dir, "notes/a.json"), join(dir, "notes/new/../a.json"), "notes/a.json"]) {
      expect(runHook(dir, "guard-file.sh", writeTool(p, "{}")).code, p).toBe(2);
    }
  });

  it("v04 AC-27: a link to a normal file is allowed", () => {
    const dir = deployHarness();
    write(dir, "src/app.ts", "export {};\n");
    const path = link(dir, "notes/app.ts", "../src/app.ts");
    expect(runHook(dir, "guard-file.sh", writeTool(path, "x")).code).toBe(0);
  });

  it("v04 AC-27: a link loop does not hang the hook", () => {
    const dir = deployHarness();
    link(dir, "notes/x", "y");
    link(dir, "notes/y", "x");
    expect(runHook(dir, "guard-file.sh", writeTool(join(dir, "notes/x"), "x")).code).toBe(0);
  });
});

describe("spec-gate: codeBy driver (AC-71)", () => {
  /** A repo whose stage spec and plan would let code through, so only codeBy can block. */
  function open(codeBy: unknown, specGate = "off"): string {
    const dir = repo("fix/login");
    patchGates(dir, { codeBy, specGate });
    return dir;
  }

  it("v04 AC-71: with codeBy driver, a chat edit of code is denied even with specGate off; docs stay open", () => {
    const dir = open("driver");
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("codeBy is \"driver\"");
    expect(r.stderr).toContain("/drive");
    expect(r.stderr).toContain('set "codeBy": "anyone" in .claude/gates.json by hand');
    expect(runHook(dir, "spec-gate.sh", edit(join(dir, "docs/notes.md")), NO_ENV).code).toBe(0);
    expect(runHook(dir, "spec-gate.sh", writeTool(join(dir, "src/new.ts")), NO_ENV).code).toBe(2);
  });

  it("v04 AC-71: a live driver call of any mode on its branch may edit code", () => {
    const dir = open("driver");
    writeRun(dir, { mode: "task" });
    writeLock(dir, RUN, LIVE);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(0);
    // The same run, interrupted: closed again.
    writeLock(dir, RUN, DEAD);
    expect(runHook(dir, "spec-gate.sh", codeEdit(dir), env(RUN)).code).toBe(2);
  });

  it("v04 AC-71: codeBy anyone (the emergency exit) changes nothing; missing is driver; an unknown value is read as driver and says so", () => {
    const anyone = open("anyone");
    expect(runHook(anyone, "spec-gate.sh", codeEdit(anyone), NO_ENV).code).toBe(0);
    const unset = repo("fix/login");
    patchGates(unset, { specGate: "off", codeBy: null });
    const u = runHook(unset, "spec-gate.sh", codeEdit(unset), NO_ENV);
    expect(u.code).toBe(2);
    expect(u.stderr).toContain("codeBy is not set, so it is \"driver\"");
    const typo = open("drivr");
    const r = runHook(typo, "spec-gate.sh", codeEdit(typo), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("codeBy is \"drivr\", which is unknown, so it is read as \"driver\"");
  });

  it("v04 AC-71: in a repo with no commits codeBy does not apply yet, and says so", () => {
    const dir = deployHarness();
    git(dir, "init", "-q", "-b", "main");
    patchGates(dir, { codeBy: null });
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout).systemMessage).toBe(
      'spec-gate: codeBy "driver" starts after the first commit; this edit is not held by it.'
    );
  });

  it("v04 AC-71: generate writes codeBy driver, so a chat edit of code is denied with no change to gates.json", () => {
    const dir = repo("fix/login");
    patchGates(dir, { specGate: "off" });
    const r = runHook(dir, "spec-gate.sh", codeEdit(dir), NO_ENV);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("codeBy is \"driver\"");
  });
});
