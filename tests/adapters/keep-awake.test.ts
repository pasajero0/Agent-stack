/** The pid-linked keep-awake tool: its command per platform, its start and its stop (Q1 load guard). */
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { describe, expect, it } from "vitest";
import { awakeCommand, keepAwake, type Spawner } from "../../src/adapters/process/keep-awake.js";

/** A fake child: it records kill and can emit `error`. */
function fakeChild(): ChildProcess & { killed: boolean } {
  const e = new EventEmitter() as ChildProcess & { killed: boolean };
  e.killed = false;
  Object.assign(e, {
    exitCode: null,
    signalCode: null,
    unref: () => undefined,
    kill: () => {
      e.killed = true;
      return true;
    },
  });
  return e;
}

describe("Q1 load guard: keep awake", () => {
  it("Q1 load AC-5: macOS runs caffeinate -i -w <driver pid>", () => {
    expect(awakeCommand("darwin", 42)).toEqual({ cmd: "caffeinate", args: ["-i", "-s", "-w", "42"] });
  });

  it("Q1 load AC-5: Linux runs systemd-inhibit holding the driver's pid", () => {
    const c = awakeCommand("linux", 42);
    expect(c?.cmd).toBe("systemd-inhibit");
    expect(c?.args).toContain("--pid=42");
  });

  it("Q1 load AC-5: the stop function kills the tool once", () => {
    const child = fakeChild();
    const seen: string[][] = [];
    const spawner: Spawner = (cmd, args) => {
      seen.push([cmd, ...args]);
      return child;
    };
    const lines: string[] = [];
    const stop = keepAwake((l) => lines.push(l), 7, "darwin", spawner);
    expect(seen).toEqual([["caffeinate", "-i", "-s", "-w", "7"]]);
    stop();
    expect(child.killed).toBe(true);
    expect(lines).toEqual([]);
  });

  it("Q1 load AC-5: a missing tool gives one line and no stop", () => {
    const child = fakeChild();
    const lines: string[] = [];
    keepAwake((l) => lines.push(l), 7, "linux", () => child);
    child.emit("error", new Error("spawn systemd-inhibit ENOENT"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("systemd-inhibit is not installed");
  });

  it("Q1 load AC-5: a platform with no tool gives one line and starts nothing", () => {
    const lines: string[] = [];
    const stop = keepAwake((l) => lines.push(l), 7, "win32", () => {
      throw new Error("must not start");
    });
    expect(lines).toHaveLength(1);
    expect(() => stop()).not.toThrow();
  });
});
