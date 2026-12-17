/** Three switches, each for one job only: keep awake, cleanup, load wait (brief 18a, follow-up 1). The switch is read from `deps.env`. */
import { afterEach, describe, expect, it } from "vitest";
import type { Deps } from "../../src/runner/types.js";
import { ok } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";
import { CHECK_ONLY, fakeLoad, fakeProcesses, machineRepo, proc, rawLocked, warningsOf } from "./machine-fixtures.js";

afterEach(cleanProjects);

const KEEP = "AGENT_STACK_KEEP_AWAKE";
const SWEEP = "AGENT_STACK_SWEEP";
const LOAD = "AGENT_STACK_LOAD_WAIT";

/** Every job has a fake; a test leaves out the fake of the job it switches off. */
function fakes() {
  const awake: string[] = [];
  const p = fakeProcesses([proc(900)]);
  const l = fakeLoad([12, 2]);
  const keepAwake: NonNullable<Deps["keepAwake"]> = () => {
    awake.push("start");
    return () => awake.push("stop");
  };
  return { awake, p, l, keepAwake, processes: p.io, load: l.io, callRole: async () => ok };
}

describe("machine: the three switches (18a, follow-up 1)", () => {
  it("keep awake off: one warning that names the switch; cleanup and load wait still work", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const f = fakes();
    const answer = await rawLocked(dir, { callRole: f.callRole, processes: f.processes, load: f.load, env: { [KEEP]: "0" } });
    expect(answer.kind).toBe("done");
    expect(warningsOf(answer).filter((w) => w.includes(`switched off by ${KEEP}=0`))).toHaveLength(1);
    expect(f.p.state.killed).toEqual([900]);
    expect(f.l.state.sleeps).toEqual([15_000]);
  });

  it("cleanup off: one warning that names the switch; keep awake and load wait still work", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const f = fakes();
    const answer = await rawLocked(dir, { callRole: f.callRole, keepAwake: f.keepAwake, load: f.load, env: { [SWEEP]: "0" } });
    expect(answer.kind).toBe("done");
    expect(warningsOf(answer).filter((w) => w === `leftover processes are not cleaned: switched off by ${SWEEP}=0`)).toHaveLength(1);
    expect(f.p.state.killed).toEqual([]);
    expect(f.awake).toEqual(["start", "stop"]);
    expect(f.l.state.sleeps).toEqual([15_000]);
  });

  it("load wait off: one warning that names the switch; keep awake and cleanup still work", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const f = fakes();
    const answer = await rawLocked(dir, { callRole: f.callRole, keepAwake: f.keepAwake, processes: f.processes, env: { [LOAD]: "0" } });
    expect(answer.kind).toBe("done");
    expect(warningsOf(answer).filter((w) => w === `load is not waited for: switched off by ${LOAD}=0`)).toHaveLength(1);
    expect(f.l.state.reads).toBe(0);
    expect(f.awake).toEqual(["start", "stop"]);
    expect(f.p.state.killed).toEqual([900]);
  });

  it("by default all three jobs are on: no switch warning", async () => {
    const dir = machineRepo(CHECK_ONLY);
    const f = fakes();
    const answer = await rawLocked(dir, { callRole: f.callRole, keepAwake: f.keepAwake, processes: f.processes, load: f.load, env: {} });
    expect(warningsOf(answer).filter((w) => w.includes("switched off"))).toEqual([]);
    expect(f.awake).toEqual(["start", "stop"]);
    expect(f.p.state.killed).toEqual([900]);
    expect(f.l.state.sleeps).toEqual([15_000]);
  });
});
