/** One run at a time: the lock of the old driver is shared with the runner (piece B1). Real git repos; the fake `claude` where a call is counted. */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import type { Answer, Deps, RoleAnswer, RoleRequest } from "../../src/runner/types.js";
import { commits, ok, put, quiet, repo, writes } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, deps, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const ID = "r-20261215-130000";
const ID2 = "r-20261215-130001";
const OLD = "r-20261201-100000";
const DEAD = 2 ** 22 + 12345; // above pid_max on macOS and Linux: never a live process

const lockFile = (dir: string): string => join(dir, ".claude", "tmp", "runs", "lock");
const runFile = (dir: string, id: string): string => join(dir, ".claude", "tmp", "workflow-runs", id, "run.json");

function putFile(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** A lock as the old driver or the runner leaves it. */
function lockOf(dir: string, id: string, pid: number): void {
  putFile(lockFile(dir), JSON.stringify({ id, pid }));
}

/** The files of a run of the old driver: its folder and run file. */
function oldRun(dir: string, status = "running"): void {
  putFile(join(dir, ".claude", "tmp", "runs", OLD, "run.json"), JSON.stringify({ id: OLD, status, mode: "task" }));
}

/** The files of a run of the runner, as the runner writes them. */
function lineRun(dir: string, id: string, status: string): void {
  putFile(runFile(dir, id), JSON.stringify({ id, branch: "feat/x", status }));
}

const job = (dir: string, id: string, workflow = "task") => ({
  projectDir: dir,
  workflow,
  task: { id, text: "Write the work file", verify: "grep -q good work.txt" },
});

interface Over {
  id?: string;
  workflow?: string;
  signal?: AbortSignal;
  role?: (call: RoleRequest) => RoleAnswer | Promise<RoleAnswer>;
  onStep?: Deps["onStep"];
}

/** The cycle with fake roles: the writer writes the work file and answers with a commit; the reader says ok. */
function go(dir: string, over: Over = {}): Promise<Answer> {
  const write = writes(dir);
  const calls: Deps = {
    ...quiet(),
    callRole: async (call) => (over.role ? over.role(call) : call.name === "implementer" ? write(call) : ok),
    ...(over.onStep ? { onStep: over.onStep } : {}),
  };
  return runWorkflowLocked({ ...job(dir, over.id ?? ID, over.workflow), ...(over.signal ? { signal: over.signal } : {}) }, calls);
}

const statusOf = (dir: string, id = ID): unknown => (JSON.parse(readFileSync(runFile(dir, id), "utf8")) as { status: string }).status;
const reasons = (a: Answer): string => (a.kind === "refused" ? a.reasons.join("\n") : "");

describe("one run at a time (B1)", () => {
  it("two starts at once in one process (one pid): one runs, the other is refused, and the fake claude has no call from it", async () => {
    const dir = roleRepo();
    const f = fake([doneWith(), reviewWith()]);
    const [a, b] = await Promise.all([runWorkflowLocked(job(dir, ID), deps(dir, f.env)), runWorkflowLocked(job(dir, ID2), deps(dir, f.env))]);
    expect(a.kind).toBe("done");
    expect(b.kind).toBe("refused");
    expect(reasons(b)).toContain(ID);
    expect(reasons(b)).toContain(String(process.pid));
    expect(f.log()).toHaveLength(2);
    expect(existsSync(lockFile(dir))).toBe(false);
    expect(existsSync(runFile(dir, ID2))).toBe(false);
  });

  it.each([
    ["live pid", process.pid, JSON.stringify({ id: OLD, pid: process.pid })],
    ["dead pid", DEAD, JSON.stringify({ id: OLD, pid: DEAD })],
    ["an unreadable file", 0, "this is not a lock"],
  ])("a lock of the old driver (%s): refused with the two commands, and the lock file is the same", async (_name, _pid, text) => {
    const dir = roleRepo();
    oldRun(dir);
    putFile(lockFile(dir), text);
    const before = readFileSync(lockFile(dir));
    const f = fake([doneWith(), reviewWith()]);
    const a = await runWorkflowLocked(job(dir, ID), deps(dir, f.env));
    expect(a.kind).toBe("refused");
    expect(reasons(a)).toContain("if no run of agent-stack works in this repository, delete the file and start again");
    expect(reasons(a)).toContain(".claude/tmp/runs/lock");
    expect(f.log()).toHaveLength(0);
    expect(readFileSync(lockFile(dir)).equals(before)).toBe(true);
    expect(existsSync(join(dir, ".claude", "tmp", "workflow-runs"))).toBe(false);
  });

  it("a live run of the runner holds the lock: refused, naming the run and the pid", async () => {
    const dir = repo();
    lineRun(dir, OLD, "running");
    lockOf(dir, OLD, process.pid);
    const before = readFileSync(lockFile(dir));
    const a = await go(dir);
    expect(a.kind).toBe("refused");
    expect(reasons(a)).toContain(OLD);
    expect(reasons(a)).toContain(String(process.pid));
    expect(readFileSync(lockFile(dir)).equals(before)).toBe(true);
    expect(commits(dir)).toBe(1);
  });

  it("the lock of a dead run of the runner is taken over, with a warning that names the dead run", async () => {
    const dir = repo();
    lineRun(dir, OLD, "running");
    lockOf(dir, OLD, DEAD);
    const a = await go(dir);
    expect(a.kind).toBe("done");
    if (a.kind === "done") expect(a.warnings.join("\n")).toContain(OLD);
    expect(commits(dir)).toBe(2);
    expect(existsSync(lockFile(dir))).toBe(false);
  });

  it("a dead run of the runner with half-done work still refuses the start, and the lock is not left", async () => {
    const dir = repo();
    lineRun(dir, OLD, "running");
    lockOf(dir, OLD, DEAD);
    put(dir, "old.txt", "half done\n");
    const a = await go(dir);
    expect(a.kind).toBe("refused");
    expect(reasons(a)).toContain("not clean");
    expect(existsSync(lockFile(dir))).toBe(false);
  });

  it("a start in the same second as a finished run: the folder of that run is not touched, and the start is refused", async () => {
    const dir = repo();
    putFile(join(dir, ".claude", "tmp", "workflow-runs", ID, "journal.jsonl"), "the journal of the first run\n");
    const a = await go(dir);
    expect(a.kind).toBe("refused");
    expect(reasons(a)).toContain("wait a second and start again");
    expect(readFileSync(join(dir, ".claude", "tmp", "workflow-runs", ID, "journal.jsonl"), "utf8")).toBe("the journal of the first run\n");
    expect(existsSync(runFile(dir, ID))).toBe(false);
    expect(existsSync(lockFile(dir))).toBe(false);
    expect(commits(dir)).toBe(1);
  });

  it("a lock with a live pid and no run file at all: treated as a live run of the runner, with no advice to cancel", async () => {
    const dir = repo();
    putFile(lockFile(dir), JSON.stringify({ id: OLD, pid: process.pid }));
    const before = readFileSync(lockFile(dir));
    const a = await go(dir);
    expect(a.kind).toBe("refused");
    expect(reasons(a)).toContain(OLD);
    expect(reasons(a)).toContain(String(process.pid));
    expect(reasons(a)).toContain("the system reused the number");
    expect(reasons(a)).not.toContain("is not a run of the runner");
    expect(readFileSync(lockFile(dir)).equals(before)).toBe(true);
  });

  it("a live run of the runner: the refusal says what to do if the pid is not agent-stack", async () => {
    const dir = repo();
    lineRun(dir, OLD, "running");
    lockOf(dir, OLD, process.pid);
    const a = await go(dir);
    expect(reasons(a)).toContain("if that pid is not agent-stack (the system reused the number)");
    expect(reasons(a)).toContain("delete the file .claude/tmp/runs/lock and start again");
  });

  it("a take-over then a refused start: the reasons carry the note, and the dead run is ended", async () => {
    const dir = repo();
    lineRun(dir, OLD, "running");
    lockOf(dir, OLD, DEAD);
    put(dir, "old.txt", "half done\n");
    const a = await go(dir);
    expect(a.kind).toBe("refused");
    expect(reasons(a)).toContain("not clean");
    expect(reasons(a)).toContain(OLD);
    expect(reasons(a)).toContain("taken over");
    expect(statusOf(dir, OLD)).toBe("ended");
  });

  it("the run file of a dead run that cannot be written is no error: the start goes on", async () => {
    const dir = repo();
    mkdirSync(runFile(dir, OLD), { recursive: true }); // a folder where the file should be: exists, cannot be read or replaced
    lockOf(dir, OLD, DEAD);
    const a = await go(dir);
    expect(a.kind).toBe("done");
  });

  it("the last run file cannot be written: the answer is kept, with a warning, and the lock is released", async () => {
    const dir = repo();
    const a = await go(dir, {
      role: (call) => {
        const answer = call.name === "implementer" ? writes(dir)(call) : ok;
        if (call.name === "implementer") {
          renameSync(runFile(dir, ID), `${runFile(dir, ID)}.moved`);
          putFile(join(runFile(dir, ID), "x"), "a folder where the file was");
        }
        return answer;
      },
    });
    expect(a.kind).toBe("done");
    if (a.kind === "done") expect(a.warnings.join("\n")).toContain("run file");
    expect(commits(dir)).toBe(2);
    expect(existsSync(lockFile(dir))).toBe(false);
  });

  it("a run id that is not of the form of a run id is refused", async () => {
    const dir = repo();
    const a = await go(dir, { id: "t1" });
    expect(a.kind).toBe("refused");
    expect(existsSync(lockFile(dir))).toBe(false);
  });

  it("the run file says running during the run, with the id and the branch", async () => {
    const dir = repo();
    let seen: unknown = null;
    await go(dir, {
      role: (call) => {
        if (call.name === "implementer") seen = JSON.parse(readFileSync(runFile(dir, ID), "utf8"));
        return call.name === "implementer" ? writes(dir)(call) : ok;
      },
    });
    expect(seen).toEqual({ id: ID, branch: "feat/x", status: "running" });
    expect(readdirSync(join(dir, ".claude", "tmp", "workflow-runs", ID)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("the lock is removed during a step: stop blocked, no commit", async () => {
    const dir = repo();
    const a = await go(dir, {
      role: (call) => {
        const answer = call.name === "implementer" ? writes(dir)(call) : ok;
        if (call.name === "implementer") unlinkSync(lockFile(dir));
        return answer;
      },
    });
    expect(a.kind).toBe("stop");
    expect(a.kind === "stop" && a.name).toBe("blocked");
    expect(a.kind === "stop" && a.reason).toContain("lock");
    expect(commits(dir)).toBe(1);
  });

  it("the lock is replaced by another id during a step: stop blocked, no commit, the foreign lock stays", async () => {
    const dir = repo();
    const foreign = JSON.stringify({ id: OLD, pid: process.pid });
    const a = await go(dir, {
      role: (call) => {
        const answer = call.name === "implementer" ? writes(dir)(call) : ok;
        if (call.name === "implementer") putFile(lockFile(dir), foreign);
        return answer;
      },
    });
    expect(a.kind).toBe("stop");
    expect(a.kind === "stop" && a.name).toBe("blocked");
    expect(a.kind === "stop" && a.reason).toContain(OLD);
    expect(commits(dir)).toBe(1);
    expect(readFileSync(lockFile(dir), "utf8")).toBe(foreign);
    expect(statusOf(dir)).toBe("ended");
  });

  it("the lock is removed during a step: the lock is not created again, and the run file is ended", async () => {
    const dir = repo();
    await go(dir, {
      role: (call) => {
        const answer = call.name === "implementer" ? writes(dir)(call) : ok;
        if (call.name === "implementer") unlinkSync(lockFile(dir));
        return answer;
      },
    });
    expect(existsSync(lockFile(dir))).toBe(false);
    expect(statusOf(dir)).toBe("ended");
  });

  describe("the lock is gone, and the run file is ended, after", () => {
    it("done", async () => {
      const dir = repo();
      expect((await go(dir)).kind).toBe("done");
      expect(existsSync(lockFile(dir))).toBe(false);
      expect(statusOf(dir)).toBe("ended");
    });

    it("a stop", async () => {
      const dir = repo();
      const a = await go(dir, { role: (call) => (call.name === "implementer" ? writes(dir)(call) : { kind: "red", reason: "bad" }) });
      expect(a.kind).toBe("stop");
      expect(existsSync(lockFile(dir))).toBe(false);
      expect(statusOf(dir)).toBe("ended");
    });

    it("an abort", async () => {
      const dir = repo();
      const ctl = new AbortController();
      const a = await go(dir, {
        signal: ctl.signal,
        role: () => {
          ctl.abort();
          return { kind: "aborted", reason: "stopped" };
        },
      });
      expect(a.kind).toBe("aborted");
      expect(existsSync(lockFile(dir))).toBe(false);
      expect(statusOf(dir)).toBe("ended");
    });

    it("a refusal: nothing is left", async () => {
      const dir = repo();
      const a = await go(dir, { workflow: "no-such-workflow" });
      expect(a.kind).toBe("refused");
      expect(existsSync(lockFile(dir))).toBe(false);
      expect(existsSync(join(dir, ".claude", "tmp", "workflow-runs"))).toBe(false);
    });

    it("a thrown error", async () => {
      const dir = repo();
      await expect(go(dir, { onStep: () => { throw new Error("boom"); } })).rejects.toThrow("boom");
      expect(existsSync(lockFile(dir))).toBe(false);
      expect(statusOf(dir)).toBe("ended");
    });
  });
});

