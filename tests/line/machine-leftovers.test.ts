/** What a run leaves behind is killed: the mark on checks, the cleanup after each step and at the end (brief 18a, wants 2 and 3). */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanEnv, spawn } from "../child-env.js";
import { ownerMark } from "../../src/line/task-cycle/machine.js";
import type { StepLine } from "../../src/line/task-cycle/types.js";
import { cleanProjects } from "./fixtures.js";
import { CHECK_ONLY, fakeLoad, fakeProcesses, ID, lockedWith, machineRepo, proc, walkWith, warningsOf } from "./machine-fixtures.js";
import { taskCycleLocked } from "../../src/line/task-cycle/lock.js";
import { ok } from "./cycle-fixtures.js";
import { ownerValue, realProcesses } from "../../src/run/adapters/process/leftovers.js";

afterEach(cleanProjects);

describe("machine: the mark on checks (18a, 2)", () => {
  it("2: a command of a run step carries the same mark as a role call of the run", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const { answer } = await walkWith(dir);
    expect(answer.kind).toBe("done");
    const seen = readFileSync(join(dir, ".claude", "tmp", "owner"), "utf8").trim();
    expect(seen).toBe(ownerValue(process.env["AGENT_STACK_OWNER"], ID, process.pid));
    expect(seen.endsWith(`${ID}:${process.pid}`)).toBe(true);
  });
});

describe("machine: leftovers (18a, 3)", () => {
  it("3: a process of the run that is alive after a step is killed, and the step line says it", async () => {
    const dir = machineRepo([{ step: "a", role: "implementer" }, { step: "b", role: "code-reviewer" }]);
    const p = fakeProcesses();
    const { answer, lines } = await walkWith(dir, { processes: p.io }, (call) => {
      if (call.step === "a") p.state.list.push(proc(900), proc(901, { owner: "r-20200101-000000:77" }), proc(process.pid));
      return { kind: "ok" };
    });
    expect(answer.kind).toBe("done");
    // The process of another run and this program are not killed.
    expect(p.state.killed).toEqual([900]);
    expect(lines[0]?.warnings).toEqual(["cleanup: killed 1: sleep"]);
    expect(lines[1]?.warnings).toEqual([]);
  });

  it("3: two steps in a row that both leave a process: each step line has its own warning", async () => {
    const dir = machineRepo([{ step: "a", role: "implementer" }, { step: "b", role: "code-reviewer" }]);
    const p = fakeProcesses();
    const { lines } = await walkWith(dir, { processes: p.io }, (call) => {
      p.state.list.push(proc(call.step === "a" ? 900 : 901, { name: call.step === "a" ? "node" : "vitest" }));
      return { kind: "ok" };
    });
    expect(p.state.killed).toEqual([900, 901]);
    expect(lines.map((l) => l.warnings)).toEqual([["cleanup: killed 1: node"], ["cleanup: killed 1: vitest"]]);
  });

  it("3: a pipeline with no run step is swept too", async () => {
    const dir = machineRepo([{ step: "a", role: "implementer" }]);
    const p = fakeProcesses([proc(900)]);
    const { answer } = await walkWith(dir, { processes: p.io });
    expect(p.state.killed).toEqual([900]);
    expect(warningsOf(answer)).toContain("cleanup: killed 1: sleep");
  });

  it("3: a process that is left after the last step is killed at the end, and the answer says it", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const p = fakeProcesses();
    // `onStep` runs after the sweep of the step: what appears here only the sweep of the end can see.
    const lines: (readonly string[])[] = [];
    const { answer } = await walkWith(dir, {
      processes: p.io,
      onStep: (l) => {
        lines.push(l.warnings);
        p.state.list.push(proc(900));
      },
    });
    expect(p.state.killed).toEqual([900]);
    expect(lines).toEqual([[]]);
    expect(warningsOf(answer)).toContain("cleanup: killed 1: sleep");
  });

  it("3: a run that stops in the middle is swept", async () => {
    const dir = machineRepo([{ step: "check", run: ["test"] }, { step: "never", role: "code-reviewer" }]);
    const p = fakeProcesses([proc(900)]);
    const { answer, lines } = await walkWith(dir, { processes: p.io });
    expect(answer.kind).toBe("stop");
    expect(lines).toHaveLength(1);
    expect(p.state.killed).toEqual([900]);
  });

  it("3: a run aborted by a signal during a check is swept", async () => {
    const dir = machineRepo([{ step: "slow", run: ["slow"] }]);
    const p = fakeProcesses([proc(900)]);
    const control = new AbortController();
    setTimeout(() => control.abort(), 400);
    const { answer } = await walkWith(dir, { processes: p.io }, undefined, control.signal);
    expect(answer.kind).toBe("aborted");
    expect(p.state.killed).toEqual([900]);
  });

  it("3: a process list that cannot be read is one warning for the run, and the run goes on", async () => {
    const dir = machineRepo([{ step: "a", role: "implementer" }, { step: "b", role: "code-reviewer" }, { step: "c", run: ["dump"] }]);
    const p = fakeProcesses([proc(900)], "ps not found");
    const { answer, lines } = await walkWith(dir, { processes: p.io });
    expect(answer.kind).toBe("done");
    expect(lines).toHaveLength(3);
    expect(warningsOf(answer).filter((w) => w === "leftover processes are not cleaned: ps not found")).toHaveLength(1);
    expect(p.state.killed).toEqual([]);
  });

  it("3: a process that cannot be told apart from the program is never killed", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const p = fakeProcesses([proc(process.pid), proc(1)]);
    await walkWith(dir, { processes: p.io });
    expect(p.state.killed).toEqual([]);
  });

  it("3: the mark of the same run id with another pid is not the mark of this program: not killed", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const p = fakeProcesses([proc(900, { owner: ownerValue(undefined, ID, process.pid + 1) })]);
    await walkWith(dir, { processes: p.io });
    expect(p.state.killed).toEqual([]);
  });

  it("3: the own token among several comma-separated tokens is found, and a list without it is not", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const p = fakeProcesses([
      proc(900, { owner: `r-20200101-000000:77,${ID}:${process.pid}` }),
      proc(901, { owner: `r-20200101-000000:77,r-20200102-000000:78` }),
    ]);
    await walkWith(dir, { processes: p.io });
    expect(p.state.killed).toEqual([900]);
  });

  it("3: a stop is also cleaned at the end: a process that only the end cleanup can see", async () => {
    const dir = machineRepo([{ step: "check", run: ["test"] }]);
    const p = fakeProcesses();
    const { answer } = await walkWith(dir, { processes: p.io, onStep: () => void p.state.list.push(proc(900)) });
    expect(answer.kind).toBe("stop");
    expect(p.state.killed).toEqual([900]);
    expect(warningsOf(answer)).toContain("cleanup: killed 1: sleep");
  });

  it("3: an abort is also cleaned at the end: a process that only the end cleanup can see", async () => {
    const dir = machineRepo([{ step: "slow", run: ["slow"] }]);
    const p = fakeProcesses();
    const control = new AbortController();
    setTimeout(() => control.abort(), 400);
    const { answer } = await walkWith(dir, { processes: p.io, onStep: () => void p.state.list.push(proc(900)) }, undefined, control.signal);
    expect(answer.kind).toBe("aborted");
    expect(p.state.killed).toEqual([900]);
    expect(warningsOf(answer)).toContain("cleanup: killed 1: sleep");
  });

  it("3: an error out of the cycle still ends with the cleanup, and keep awake is stopped", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const p = fakeProcesses();
    const events: string[] = [];
    const run = lockedWith(dir, {
      processes: p.io,
      keepAwake: () => () => void events.push("awake stopped"),
      onStep: () => {
        p.state.list.push(proc(900));
        throw new Error("the screen is gone");
      },
    });
    await expect(run).rejects.toThrow("the screen is gone");
    expect(p.state.killed).toEqual([900]);
    expect(events).toEqual(["awake stopped"]);
  });

  it("3: a second Ctrl-C ends the program: the exit handler cleans up, and it is gone when the run ends", async () => {
    const dir = machineRepo([{ step: "a", role: "implementer" }]);
    const p = fakeProcesses();
    const before = new Set(process.listeners("exit"));
    let killedByExit: number[] = [];
    const { answer } = await walkWith(dir, { processes: p.io }, () => {
      p.state.list.push(proc(900));
      for (const handler of process.listeners("exit").filter((l) => !before.has(l))) (handler as () => void)();
      killedByExit = [...p.state.killed];
      return { kind: "ok" };
    });
    expect(answer.kind).toBe("done");
    expect(killedByExit).toEqual([900]);
    expect(process.listeners("exit").filter((l) => !before.has(l))).toEqual([]);
  });
});

describe("machine: the processes of a dead run (18a, 3)", () => {
  const OLD = "r-20261201-100000";
  const DEAD = 2 ** 22 + 12345;
  const putFile = (path: string, text: string): void => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };

  it("3: when the lock of a dead run is taken over, the processes with its token are killed", async () => {
    const dir = machineRepo(CHECK_ONLY);
    putFile(join(dir, ".claude", "tmp", "runs", "lock"), JSON.stringify({ id: OLD, pid: DEAD }));
    putFile(join(dir, ".claude", "tmp", "line-runs", OLD, "run.json"), JSON.stringify({ id: OLD, branch: "feat/x", status: "running" }));
    const p = fakeProcesses([proc(900, { owner: ownerValue(undefined, OLD, DEAD) }), proc(901, { owner: ownerValue(undefined, OLD, DEAD + 1) })]);
    const { answer } = await lockedWith(dir, { processes: p.io });
    expect(answer.kind).toBe("done");
    expect(p.state.killed).toEqual([900]);
    expect(warningsOf(answer)).toContain("cleanup: killed 1: sleep");
  });
});

describe("machine: a real process that leaves the group of the check (18a, 3)", () => {
  const job = (dir: string) => ({ projectDir: dir, pipeline: "task-cycle", task: { id: ID, text: "Leave a process", verify: "" } });
  const pids: number[] = [];

  /** A `node` that waits 300 s, in a new session (in no process group of a check), with the mark of the run. Not `sleep`: on macOS `ps -E` hides the environment of Apple-signed programs (defect 193). */
  function leave(): number {
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300000)"], { detached: true, stdio: "ignore", env: cleanEnv({ AGENT_STACK_OWNER: ownerMark(ID) }) });
    child.unref();
    const pid = child.pid ?? 0;
    pids.push(pid);
    return pid;
  }

  // The test started these processes itself: a failing test must not leave them for 300 s.
  afterEach(() => {
    for (const pid of pids.splice(0)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // already gone
      }
    }
  });

  it("3: (a) a `node` started in a new session with the mark is gone after the step", async () => {
    const dir = machineRepo([{ step: "noop", run: ["noop"] }]);
    const lines: string[][] = [];
    const reason = realProcesses.markCheck();
    if (reason !== null) {
      // CI runs Linux, where `ps` works: there the proof is a must. A sandbox of a chat may deny `ps`: say so, loudly.
      expect(process.env["CI"], `NOT PROVED: ps denied (${reason}); CI must prove the kill`).toBeUndefined();
      console.warn(`NOT PROVED: ps denied (${reason}); run this test in a terminal outside the sandbox`);
    }
    const pid = leave();
    expect(pid).toBeGreaterThan(1);
    const deps = { callRole: async () => ok, processes: realProcesses, load: fakeLoad([null]).io, keepAwake: () => () => undefined, onStep: (l: StepLine) => void lines.push(l.warnings) };
    const answer = await taskCycleLocked(job(dir), deps);
    expect(answer.kind).toBe("done");
    if (reason !== null) return;
    expect(lines).toEqual([["cleanup: killed 1: node"]]);
    expect(warningsOf(answer)).toContain("cleanup: killed 1: node");
    // SIGKILL is sent before the answer; the system takes the process away a moment later.
    for (let i = 0; i < 40 && alive(pid); i++) await new Promise((r) => setTimeout(r, 50));
    expect(alive(pid)).toBe(false);
  });

  it("3: (b) when `ps` fails, the run says so once and goes on, and the process stays", async () => {
    const dir = machineRepo([{ step: "noop", run: ["noop"] }]);
    const p = fakeProcesses([], "ps failed: denied");
    const pid = leave();
    const { answer } = await walkWith(dir, { processes: p.io });
    expect(answer.kind).toBe("done");
    expect(warningsOf(answer).filter((w) => w === "leftover processes are not cleaned: ps failed: denied")).toHaveLength(1);
    expect(alive(pid)).toBe(true);
  });
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
