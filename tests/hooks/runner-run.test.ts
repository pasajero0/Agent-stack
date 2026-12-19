/**
 * With codeBy "driver", spec-gate lets the writer of a live run of the runner edit code (piece B1).
 * The run is the lock of the old driver plus `.claude/tmp/workflow-runs/<id>/run.json`; guard-file keeps the agent out of that folder.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { spawnSync } from "../child-env.js";
import { cleanupProjects, deployHarness, edit, git, runHook, write, writeTool } from "./fixture.js";

afterAll(cleanupProjects);

const ID = "r-20261215-130000";
const OTHER = "r-20261215-140000";
const LIVE = process.pid;
const DEAD = 2 ** 22 + 12345; // above pid_max on macOS and Linux: never a live process
const BRANCH = "feat/x";

function repo(specGate: string): string {
  const dir = deployHarness();
  const file = join(dir, ".claude/gates.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf-8")), codeBy: "driver", specGate }, null, 2));
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# demo\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", BRANCH);
  return dir;
}

interface Live {
  id?: string;
  pid?: number;
  status?: string;
  branch?: string;
}

/** What the runner writes: the lock of the driver and the run file of the runner. */
function liveRun(dir: string, o: Live = {}): void {
  const id = o.id ?? ID;
  write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id, pid: o.pid ?? LIVE }));
  write(dir, `.claude/tmp/workflow-runs/${id}/run.json`, JSON.stringify({ id, branch: o.branch ?? BRANCH, status: o.status ?? "running" }));
}

const gate = (dir: string, env: Record<string, string>) => runHook(dir, "spec-gate.sh", edit(join(dir, "src/app.ts")), env);
const asRun = { AGENT_STACK_RUN: ID };

/** The hook function itself, with an optional mode. */
function onBranch(dir: string, mode: string, env: Record<string, string> = asRun): number | null {
  const lib = join(dir, ".claude/hooks/gates-lib.sh");
  return spawnSync("bash", ["-c", `. "${lib}"; driver_run_on_branch ${mode}`], { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env } }).status;
}

describe("a live run of the runner opens code to its writer (B1)", () => {
  it.each(["stage", "strict"])("specGate %s: an Edit of code passes", (specGate) => {
    const dir = repo(specGate);
    liveRun(dir);
    const r = gate(dir, asRun);
    expect(r.code, r.stderr).toBe(0);
  });

  it("a Write of a new source file passes too", () => {
    const dir = repo("strict");
    liveRun(dir);
    expect(runHook(dir, "spec-gate.sh", writeTool(join(dir, "src/new.ts")), asRun).code).toBe(0);
  });

  const cases: Array<[string, (dir: string) => Record<string, string>]> = [
    ["no variable", (dir) => (liveRun(dir), { AGENT_STACK_RUN: "" })],
    ["another id", (dir) => (liveRun(dir), { AGENT_STACK_RUN: OTHER })],
    ["a dead pid", (dir) => (liveRun(dir, { pid: DEAD }), asRun)],
    ["another branch", (dir) => (liveRun(dir, { branch: "feat/other" }), asRun)],
    ["status ended", (dir) => (liveRun(dir, { status: "ended" }), asRun)],
    [
      "no run file",
      (dir) => {
        write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: ID, pid: LIVE }));
        return asRun;
      },
    ],
    [
      "a malformed run file",
      (dir) => {
        liveRun(dir);
        write(dir, `.claude/tmp/workflow-runs/${ID}/run.json`, "{ not json");
        return asRun;
      },
    ],
    [
      "a run file of another id",
      (dir) => {
        liveRun(dir);
        write(dir, `.claude/tmp/workflow-runs/${ID}/run.json`, JSON.stringify({ id: OTHER, branch: BRANCH, status: "running" }));
        return asRun;
      },
    ],
    [
      "an id such as ../x",
      (dir) => {
        write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: "../x", pid: LIVE }));
        write(dir, ".claude/tmp/x/run.json", JSON.stringify({ id: "../x", branch: BRANCH, status: "running" }));
        return { AGENT_STACK_RUN: "../x" };
      },
    ],
  ];
  it.each(cases)("%s: the Edit of code is blocked", (_name, setup) => {
    const dir = repo("off");
    const env = setup(dir);
    const r = gate(dir, env);
    expect(r.code, r.stderr).toBe(2);
    expect(r.stderr).toContain("only the driver edits code here");
  });

  it("the lock holds another id with a live pid, though the run file of AGENT_STACK_RUN is running here: blocked", () => {
    const dir = repo("off");
    liveRun(dir);
    write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: OTHER, pid: LIVE }));
    const r = gate(dir, asRun);
    expect(r.code, r.stderr).toBe(2);
    expect(onBranch(dir, "")).toBe(1);
  });

  it("no mode matches a run of the runner; mode task does not; the real spec-gate lets its writer edit code", () => {
    const dir = repo("strict");
    liveRun(dir);
    expect(onBranch(dir, "")).toBe(0);
    expect(onBranch(dir, "task")).toBe(1);
    const r = gate(dir, asRun);
    expect(r.code, r.stderr).toBe(0);
  });

  it("the old driver is as before: its run file is not a run of the runner, and a task run is matched by mode task", () => {
    const dir = repo("strict");
    write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: ID, pid: LIVE }));
    write(dir, `.claude/tmp/runs/${ID}/run.json`, JSON.stringify({ id: ID, mode: "task", status: "running", branch: BRANCH }));
    expect(onBranch(dir, "task")).toBe(0);
    expect(onBranch(dir, "")).toBe(0);
    // the spec-gate hook still opens code only for the old words it knows: a task run on a branch with no stage is not enough
    expect(gate(dir, asRun).code).toBe(2);
  });
});

describe("guard-file keeps the agent out of the folder of the runner (B1)", () => {
  it("a Write to .claude/tmp/workflow-runs/<id>/run.json is blocked and says who writes there", () => {
    const dir = repo("off");
    liveRun(dir);
    const r = runHook(dir, "guard-file.sh", writeTool(join(dir, `.claude/tmp/workflow-runs/${ID}/run.json`)), asRun);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("agent-stack start");
  });

  it("an Edit of the journal there is blocked too", () => {
    const dir = repo("off");
    expect(runHook(dir, "guard-file.sh", edit(join(dir, `.claude/tmp/workflow-runs/${ID}/journal.jsonl`)), asRun).code).toBe(2);
  });
});

describe("run-status with a run of the runner (B1)", () => {
  const status = (dir: string) => spawnSync(join(dir, ".claude/bin/run-status"), [], { cwd: dir, encoding: "utf-8", input: "{}" });

  it("a live run of the runner prints one true line and exits 0", () => {
    const dir = repo("off");
    liveRun(dir);
    const r = status(dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(`workflow run ${ID} · running\n`);
  });

  it.each([
    ["a dead pid", { pid: DEAD }],
    ["status ended", { status: "ended" }],
  ])("%s: prints nothing and exits 0", (_name, o) => {
    const dir = repo("off");
    liveRun(dir, o);
    const r = status(dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
  });
});

describe("the folder workflow-runs is closed exactly as the folder runs is (brief 21)", () => {
  const dir = deployHarness();

  it.each([
    ".claude/tmp/workflow-runs/lock",
    `.claude/tmp/workflow-runs/${ID}/run.json`,
    `.claude/tmp/workflow-runs/${ID}/calls/1-implementer.json`,
    `.Claude/TMP/Workflow-Runs/${ID}/run.json`,
    `src/../.claude/tmp/workflow-runs/${ID}/run.json`,
    `.claude/./tmp//workflow-runs/${ID}/run.json`,
  ])("blocks Edit and Write to %s", (rel) => {
    for (const input of [edit(join(dir, rel)), writeTool(join(dir, rel), "{}")]) {
      const r = runHook(dir, "guard-file.sh", input, asRun);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain("only agent-stack start and resume write there");
    }
  });

  it("reading it, and writing next to it, stay allowed", () => {
    expect(runHook(dir, "guard-file.sh", { tool_name: "Read", tool_input: { file_path: join(dir, `.claude/tmp/workflow-runs/${ID}/run.json`) } }).code).toBe(0);
    for (const rel of [".claude/tmp/workflow-runs.md", ".claude/tmp/workflow-runsheet/x.md"]) {
      expect(runHook(dir, "guard-file.sh", writeTool(join(dir, rel))).code).toBe(0);
    }
  });

  it("a run file in the old folder line-runs opens nothing: the old name is no run folder", () => {
    const d = repo("strict");
    write(d, ".claude/tmp/runs/lock", JSON.stringify({ id: ID, pid: LIVE }));
    write(d, `.claude/tmp/line-runs/${ID}/run.json`, JSON.stringify({ id: ID, branch: BRANCH, status: "running" }));
    expect(gate(d, asRun).code).toBe(2);
  });
});
