/**
 * List 2 item 4, stop1 AC-5: `--resume` kills the leftover processes of a driver of this run killed with SIGKILL, before the
 * first step, and records them with when `resume`. Fake process io; tests/run/engine-run-ends.test.ts runs the same
 * with real processes (`pnpm test:procs`).
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import type { ProcEntry, ProcessIo } from "../../src/run/adapters/process/leftovers.js";
import { DEAD_PID, DESC, impl, makeFakeExecutable, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const S = "Wed Dec 9 12:00:00 2026";
const entry = (over: Partial<ProcEntry>): ProcEntry => ({
  pid: 100, ppid: 1, pgid: 100, zombie: false, ageSec: 65, name: "node", owner: null, start: S, ...over,
});

/** A fake io over `list`: a killed pid leaves the list; `markCheck` gives `off`. */
function fakeIo(list: ProcEntry[], off: string | null = null) {
  const killed: number[] = [];
  const now = (): ProcEntry[] => list.filter((e) => !killed.includes(e.pid));
  const io: ProcessIo = {
    read: now,
    readAsync: () => Promise.resolve(now()),
    kill(pid) {
      killed.push(pid);
    },
    markCheck: () => off,
  };
  return { io, killed };
}

/** A run waiting at gate:accept, and the process list a driver of it killed with SIGKILL left behind. */
async function waitingRun() {
  const r = repo();
  r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
  expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
  const id = r.run().id;
  const list = [
    entry({ pid: 9001, owner: `${id}:${DEAD_PID}`, name: "bash" }),
    entry({ pid: 9002, pgid: 9002, owner: `${id}:${DEAD_PID}`, name: "node (worker)" }),
    entry({ pid: 9003, ppid: 9002, pgid: 9002, owner: null, name: "node (grandchild)" }),
    entry({ pid: 9004, owner: `r-20200101-000000:${DEAD_PID}`, name: "other run" }),
    entry({ pid: 9005, owner: `${id}:${process.ppid}`, name: "live driver" }),
    entry({ pid: 9006, owner: null, name: "unmarked" }),
  ];
  return { r, id, list };
}

describe("list2-4 kill -9: --resume cleans up the leftover processes of a killed driver", () => {
  it("list2-4 kill -9: kills the dead driver's processes and their children before the first step, one record when resume", async () => {
    const { r, list } = await waitingRun();
    const { io, killed } = fakeIo(list);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }), processes: io })).toBe(0);
    expect([...killed].sort((a, b) => a - b)).toEqual([9001, 9002, 9003]);
    const records = (r.run().cleanups ?? []).filter((c) => c.when === "resume");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ step: "gate:accept", count: 3, failed: 0 });
    expect(records[0]?.killed.map((k) => k.name)).toEqual(["bash", "node (worker)", "node (grandchild)"]);
    const line = "Cleanup after gate:accept (resume): killed 3 leftover processes of this run: bash (1:05), node (worker) (1:05), node (grandchild) (1:05)";
    const t = text(r);
    expect(t).toContain(line);
    // Before the first step: the line comes before the gate's answer is applied.
    expect(r.out.indexOf(line)).toBe(0);
  });

  it("list2-4 kill -9: with no process of a dead driver, --resume adds no record and prints no cleanup line", async () => {
    const { r, list } = await waitingRun();
    const { io, killed } = fakeIo(list.filter((e) => e.pid >= 9004));
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }), processes: io })).toBe(0);
    expect(killed).toEqual([]);
    expect(r.run().cleanups ?? []).toEqual([]);
    expect(text(r)).not.toContain("(resume)");
  });

  it("list2-4 kill -9: with cleanup off, --resume kills nothing", async () => {
    const { r, list } = await waitingRun();
    const { io, killed } = fakeIo(list, "ps failed: test");
    // gate:cleanup-off takes g: go on without cleanup.
    expect(await resumeRun({ ...r.opts({ gate: ["g", "a"] }), processes: io })).toBe(0);
    expect(killed).toEqual([]);
    expect((r.run().cleanups ?? []).filter((c) => c.when === "resume")).toEqual([]);
  });
});
