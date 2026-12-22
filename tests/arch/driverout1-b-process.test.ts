/** driverout1 task 2: keep awake, the signals and the cleanup of leftovers have homes outside the driver, and behave as before. */
import * as fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { awakeCommand } from "../../src/adapters/process/keep-awake.js";
import { cleanup, cleanupIsOff, markCheckOnce, type ProcessIo } from "../../src/adapters/process/leftovers.js";
import { ownSet } from "../../src/adapters/process/process-watch.js";
import type { ProcEntry } from "../../src/adapters/process/proc-types.js";
import * as driver from "../../src/run/adapters/process/leftovers.js";
import { runImports } from "../helpers/run-imports.js";

vi.mock("node:fs", async (orig) => {
  const real = await orig<typeof import("node:fs")>();
  return {
    ...real,
    writeFileSync: vi.fn(real.writeFileSync),
    appendFileSync: vi.fn(real.appendFileSync),
    mkdirSync: vi.fn(real.mkdirSync),
    renameSync: vi.fn(real.renameSync),
    openSync: vi.fn(real.openSync),
  };
});

const TOKEN = "r-20261222-140000:4242";

/** The two type imports of `Role` that task 3 moves (PLAN-B, "Callers to rewrite"). */
const ROLE_TYPE = ["src/adapters/claude/args.ts", "src/adapters/claude/types.ts"].map((f) => `${f}: ../../run/core/types/types.js`);

const fakeIo = (list: ProcEntry[] = [], killed: number[] = []): ProcessIo => ({
  read: () => list,
  readAsync: () => Promise.resolve(list),
  kill: (pid) => {
    killed.push(pid);
  },
  markCheck: () => null,
});

describe("driverout1: the process code of the runner", () => {
  it("driverout1 AC-3: src/guards/machine.ts, src/commands/line-output.ts and src/adapters import nothing from src/run", () => {
    const found = runImports(["src/guards/machine.ts", "src/commands/line-output.ts", "src/adapters"]);
    expect(found.filter((line) => !ROLE_TYPE.includes(line.replace(/:\d+:/, ":")))).toEqual([]);
  });

  it("driverout1 AC-14: on macOS the program is caffeinate -i -s -w <pid>, on Linux systemd-inhibit holds tail --pid=<pid> and gives agent-stack start as the reason", () => {
    expect(awakeCommand("darwin", 42)).toEqual({ cmd: "caffeinate", args: ["-i", "-s", "-w", "42"] });
    expect(awakeCommand("linux", 42)).toEqual({
      cmd: "systemd-inhibit",
      args: ["--what=idle:sleep", "--who=agent-stack", "--why=agent-stack start", "--mode=block", "tail", "--pid=42", "-f", "/dev/null"],
    });
  });

  it("driverout1 AC-14: the driver file and the new home share one answer of the mark check", () => {
    const viaDriver = fakeIo();
    expect(markCheckOnce(viaDriver)).toBeNull();
    expect(driver.turnCleanupOff(viaDriver, "gone")).toBe(true);
    expect(cleanupIsOff(viaDriver)).toBe(true);
    expect(markCheckOnce(viaDriver)).toBe("gone");

    const viaHome: ProcessIo = { ...fakeIo(), markCheck: () => "no list" };
    expect(markCheckOnce(viaHome)).toBe("no list");
    expect(driver.cleanupIsOff(viaHome)).toBe(true);
    expect(driver.cleanupOn(viaHome)).toBe(false);
  });

  it("driverout1 AC-14: cleanup kills the marked processes, not the program, and writes no file under .claude/tmp/runs", () => {
    const entry = (pid: number, ppid: number, owner: string | null): ProcEntry => ({
      pid, ppid, pgid: pid, zombie: false, ageSec: 5, name: "node", owner, start: "1",
    });
    const killed: number[] = [];
    const list = [entry(process.pid, 1, TOKEN), entry(900_001, 1, TOKEN), entry(900_002, 900_001, null), entry(900_003, 1, null)];
    vi.clearAllMocks();
    cleanup(fakeIo(list, killed), ownSet(900_000, TOKEN), "end");
    expect(killed).toEqual([900_001, 900_002]);
    const writes = [fs.writeFileSync, fs.appendFileSync, fs.mkdirSync, fs.renameSync, fs.openSync].flatMap((f) => vi.mocked(f).mock.calls);
    expect(writes).toEqual([]);
  });
});
