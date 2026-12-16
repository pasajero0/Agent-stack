/** The machine does not sleep while a run of the line works (brief 18a, want 1). Fake keep-awake: no test starts a real `caffeinate`. */
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import { startAwake } from "../../src/line/task-cycle/machine.js";
import type { Deps } from "../../src/line/task-cycle/types.js";
import { cleanProjects } from "./fixtures.js";
import { CHECK_ONLY, lockedWith, machineRepo, warningsOf } from "./machine-fixtures.js";

afterEach(cleanProjects);

/** A fake `keepAwake`: it logs `start` and `stop` into `events`, and says `missing` through `note` when given. */
function fakeAwake(events: string[], missing?: string): NonNullable<Deps["keepAwake"]> {
  return (note) => {
    events.push("start");
    if (missing !== undefined) note(missing);
    return () => events.push("stop");
  };
}

describe("machine: keep awake (18a, 1)", () => {
  it("1: the machine is kept awake before the first step, and released after the last one", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const events: string[] = [];
    const { answer } = await lockedWith(dir, { keepAwake: fakeAwake(events), onStep: () => events.push("step") });
    expect(answer.kind).toBe("done");
    expect(events).toEqual(["start", "step", "stop"]);
  });

  it("1: a run that stops is released too", async () => {
    // `test` is red until work.txt says good, and the step has no onRed: the run stops.
    const dir = machineRepo([{ step: "check", run: ["test"] }]);
    const events: string[] = [];
    const { answer } = await lockedWith(dir, { keepAwake: fakeAwake(events) });
    expect(answer.kind).toBe("stop");
    expect(events).toEqual(["start", "stop"]);
  });

  it("1: a missing tool is one warning in the answer, and the run goes on", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const events: string[] = [];
    const note = "keep awake: caffeinate is not installed; the machine may sleep during the run";
    const { answer } = await lockedWith(dir, { keepAwake: fakeAwake(events, note) });
    expect(answer.kind).toBe("done");
    expect(warningsOf(answer).filter((w) => w === note)).toHaveLength(1);
  });

  it("1: Linux: a `systemd-inhibit` that stops with an error is a note; a stop by the run, or an exit 0, is not", () => {
    const children: EventEmitter[] = [];
    const spawner = (): ChildProcess => {
      const child = Object.assign(new EventEmitter(), { unref: () => undefined, kill: () => true, exitCode: null, signalCode: null });
      children.push(child);
      return child as unknown as ChildProcess;
    };
    const notes: string[] = [];
    startAwake({ env: {} }, (l) => notes.push(l), { platform: "linux", spawner });
    children[0]?.emit("exit", 0, null);
    children[0]?.emit("exit", null, "SIGTERM");
    expect(notes).toEqual([]);
    children[0]?.emit("exit", 1, null);
    expect(notes).toEqual(["keep awake: systemd-inhibit stopped with exit code 1; the machine may sleep during the run"]);
  });

  it("1: a note that comes after the start of the run is in the answer too", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const note = "keep awake: caffeinate is not installed; the machine may sleep during the run";
    let late: (line: string) => void = () => undefined;
    const keepAwake: NonNullable<Deps["keepAwake"]> = (n) => {
      late = n;
      return () => undefined;
    };
    const { answer } = await lockedWith(dir, { keepAwake, onStep: () => late(note) });
    expect(warningsOf(answer).filter((w) => w === note)).toHaveLength(1);
  });
});
