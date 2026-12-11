/** Defect 131: a keep-awake must end by itself, and one that may still live must stay visible. */
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { awakeKiller, leftoverAwake, makeAwake, realAwakeIo, stopAwakeOf, sweepAwake, type AwakeIo, type Killer } from "../../src/run/adapters/process/keep-awake.js";
import { statusRun } from "../../src/run/flows/runner/status.js";
import { runDir, writeRun } from "../../src/run/core/run-file/store.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const ID = "r-20260101-000000";
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(status: RunFile["status"] = "cancelled") {
  const dir = mkdtempSync(join(tmpdir(), "awake-left-"));
  dirs.push(dir);
  mkdirSync(runDir(dir, ID), { recursive: true });
  const run: RunFile = {
    id: ID, description: "d", mode: "task", specFlow: "merge", specApproved: null, status, next: "implement:T1", returnTo: null,
    limitReason: null, proposal: null, stage: null, stagePrefill: null, size: null, branch: "main", baseCommit: null, tasks: [],
    createdBranches: [], gates: [], answers: [], humanDecisions: [], costUsd: 0, costUnknownCalls: 0, card: null, steps: [],
    estimateSec: null, calls: 0, fuse: { calls: 40 },
  };
  writeRun(dir, run);
  return { dir, file: join(runDir(dir, ID), "awake.pid") };
}

const errno = (code: string): Error => Object.assign(new Error(code), { code });

/** A signal that finds every process, and records what was sent. */
function signals(fail: (pid: number, sig: NodeJS.Signals | 0) => string | null = () => null) {
  const sent: [number, NodeJS.Signals | 0][] = [];
  const send = (pid: number, sig: NodeJS.Signals | 0): void => {
    const code = fail(pid, sig);
    if (code !== null) throw errno(code);
    sent.push([pid, sig]);
  };
  return { send, sent };
}

describe("defect 131: awake.pid stays while the process may live", () => {
  it("defect 131: the pid file stays when the process cannot be checked", () => {
    const t = setup();
    writeFileSync(t.file, "4242\n");
    const s = signals((_p, sig) => (sig === 0 ? "EPERM" : null));
    stopAwakeOf(t.dir, ID, awakeKiller(() => null, s.send));
    expect(readFileSync(t.file, "utf-8").trim()).toBe("4242");
    expect(s.sent).toEqual([]);
  });

  it("defect 131: the pid file stays when the kill is refused", () => {
    const t = setup();
    writeFileSync(t.file, "4242\n");
    const s = signals((_p, sig) => (sig === 0 ? null : "EPERM"));
    sweepAwake(t.dir, awakeKiller(() => "caffeinate", s.send));
    expect(existsSync(t.file)).toBe(true);
  });

  it("defect 131: the file goes when the kill succeeds, the pid is gone, or another program has the pid", () => {
    const cases = [
      awakeKiller(() => "caffeinate", signals().send),
      awakeKiller(() => null, signals(() => "ESRCH").send),
      awakeKiller(() => "node", signals().send),
    ];
    for (const kill of cases) {
      const t = setup();
      writeFileSync(t.file, "4242\n");
      stopAwakeOf(t.dir, ID, kill);
      expect(existsSync(t.file)).toBe(false);
    }
  });

  it("defect 131: only an answer of true removes the pid file", () => {
    const t = setup();
    writeFileSync(t.file, "4242\n");
    stopAwakeOf(t.dir, ID, (() => undefined) as unknown as Killer);
    stopAwakeOf(t.dir, ID, () => false);
    stopAwakeOf(t.dir, ID, realAwakeIo("darwin", { AGENT_STACK_KEEP_AWAKE: "0" }).kill);
    expect(readFileSync(t.file, "utf-8").trim()).toBe("4242");
    stopAwakeOf(t.dir, ID, () => true);
    expect(existsSync(t.file)).toBe(false);
  });

  it("defect 131: another program with the pid is never signalled", () => {
    const s = signals();
    awakeKiller(() => "node", s.send)(4242);
    expect(s.sent).toEqual([[4242, 0]]);
  });

  it("defect 131: a new keep-awake does not drop the pid of one that may still live", () => {
    const t = setup("running");
    writeFileSync(t.file, "4242\n");
    const io: AwakeIo = {
      spawner: () => Object.assign(new EventEmitter(), { pid: 101, unref: () => undefined }) as unknown as ChildProcess,
      kill: () => false,
      platform: "darwin",
      enabled: true,
    };
    makeAwake(t.dir, ID, 20, () => undefined, io).gate();
    expect(readFileSync(t.file, "utf-8").trim().split("\n")).toEqual(["4242", "101"]);
  });
});

describe("defect 131: every keep-awake command has an end", () => {
  it("defect 131: step and gate commands carry -w or -t (Linux: --pid or a sleep in seconds)", () => {
    for (const platform of ["darwin", "linux"] as const) {
      for (const gateMin of [0, 20]) {
        const t = setup("running");
        const spawned: string[][] = [];
        const io: AwakeIo = {
          spawner: (cmd, args) => {
            spawned.push([cmd, ...args]);
            return Object.assign(new EventEmitter(), { pid: 100 + spawned.length, unref: () => undefined }) as unknown as ChildProcess;
          },
          kill: () => true,
          platform,
          enabled: true,
        };
        const a = makeAwake(t.dir, ID, gateMin, () => undefined, io);
        a.step();
        a.gate();
        const sec = String((gateMin === 0 ? 12 * 60 : gateMin) * 60);
        if (platform === "darwin") {
          expect(spawned).toEqual([
            ["caffeinate", "-i", "-s", "-w", String(process.pid)],
            ["caffeinate", "-i", "-s", "-t", sec],
          ]);
        } else {
          expect(spawned[0]!.slice(-4)).toEqual(["tail", `--pid=${process.pid}`, "-f", "/dev/null"]);
          expect(spawned[1]!.slice(-2)).toEqual(["sleep", sec]);
        }
      }
    }
  });
});

describe("defect 131: run --status names a leftover keep-awake", () => {
  const io: AwakeIo = { spawner: () => { throw new Error("off"); }, kill: () => false, commandOf: () => "caffeinate", platform: "darwin", enabled: true };
  const status = async (dir: string, json = false, awakeIo: AwakeIo = io): Promise<string> => {
    const lines: string[] = [];
    await statusRun({ projectDir: dir, out: (l) => lines.push(l), awakeIo, json });
    return lines.join("\n");
  };

  it("defect 131: status names the pid and the line to stop it", async () => {
    const t = setup("cancelled");
    writeFileSync(t.file, "4242\n");
    const text = await status(t.dir);
    expect(text).toContain(`Leftover keep-awake of run ${ID}`);
    expect(text).toContain("pid 4242");
    expect(text).toContain("outside the sandbox: kill 4242");
  });

  it("defect 131: a pid the process list does not answer for is named as not checked", async () => {
    const t = setup("cancelled");
    writeFileSync(t.file, "4242\n");
    for (const json of [false, true]) {
      const text = await status(t.dir, json, { ...io, commandOf: () => null });
      expect(text).toContain("pid 4242 was not checked");
      expect(text).toContain("caffeinate or systemd-inhibit");
      expect(text).toContain("ps -p 4242 -o comm=");
      expect(text).toContain("then: kill 4242");
      expect(text).not.toContain("Stop it outside the sandbox");
    }
  });

  it("defect 131: status --json names it in the warnings", async () => {
    const t = setup("finished");
    writeFileSync(t.file, "4242\n");
    const out = JSON.parse(await status(t.dir, true)) as { warnings: string[] };
    expect(out.warnings.join("\n")).toContain("kill 4242");
  });

  it("defect 131: a run that waits at a gate has no leftover", async () => {
    const t = setup("waiting");
    writeFileSync(t.file, "4242\n");
    expect(leftoverAwake(t.dir)).toEqual([]);
    expect(await status(t.dir)).not.toContain("Leftover keep-awake");
  });
});
