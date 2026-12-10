/**
 * List 2 item 4, stop1 AC-5: the leftover processes of a driver killed with SIGKILL. At `--resume` the driver matches
 * every token `<this run id>:<P>` whose driver pid P is not its own and is not alive, and cleans up the dead driver's
 * process set: those processes and their children. Fake process io.
 */
import { describe, expect, it } from "vitest";

import { cleanup, cleanupRecord, deadDriverToken, type ProcEntry, type ProcessIo } from "../../src/run/adapters/process/leftovers.js";
import { deadDriverSet } from "../../src/run/adapters/process/process-watch.js";

const RUN = "r-20261209-120000";
const DEAD = 4_999_999;
const LIVE = 4242;
const SELF = 7777;
const S = "Wed Dec 9 12:00:00 2026";
const AT = "2026-12-09T12:00:00.000Z";
const alive = (pid: number): boolean => pid === LIVE || pid === SELF;
const match = deadDriverToken(RUN, SELF, alive);

const entry = (over: Partial<ProcEntry>): ProcEntry => ({
  pid: 100, ppid: 1, pgid: 100, zombie: false, ageSec: 5, name: "node", owner: null, start: S, ...over,
});

function fakeIo(list: ProcEntry[]) {
  const killed: number[] = [];
  const io: ProcessIo = {
    read: () => list,
    readAsync: () => Promise.resolve(list),
    kill(pid) {
      killed.push(pid);
    },
    markCheck: () => null,
  };
  return { io, killed };
}

describe("deadDriverToken: which tokens belong to a dead driver of this run", () => {
  it("list2-4 kill -9: matches this run's token with a dead driver pid", () => {
    expect(match(`${RUN}:${DEAD}`)).toBe(true);
  });

  it("list2-4 kill -9: never matches the own driver pid, a live driver pid or another run", () => {
    expect(match(`${RUN}:${SELF}`)).toBe(false);
    expect(match(`${RUN}:${LIVE}`)).toBe(false);
    expect(match(`r-20200101-000000:${DEAD}`)).toBe(false);
  });

  it("list2-4 kill -9: never matches a token that is not <run id>:<pid>", () => {
    for (const t of [RUN, `${RUN}:`, `${RUN}:abc`, `${RUN}:0`, `${RUN}:-5`, `${RUN}:${DEAD}x`, `x${RUN}:${DEAD}`]) expect(match(t), t).toBe(false);
  });
});

describe("deadDriverSet: cleanup of a dead driver's leftover processes", () => {
  it("list2-4 kill -9: kills the processes with a dead driver's token and their children, records when resume", () => {
    const list = [
      entry({ pid: 200, owner: `${RUN}:${DEAD}`, name: "bash" }),
      entry({ pid: 201, ppid: 1, pgid: 201, owner: `r-20200101-000000:1,${RUN}:${DEAD}`, name: "node (worker)" }),
      // A child that holds no mark: it joins by its parent.
      entry({ pid: 202, ppid: 201, pgid: 201, owner: null, name: "node (grandchild)" }),
      entry({ pid: 300, owner: `${RUN}:${SELF}`, name: "own" }),
      entry({ pid: 301, owner: `${RUN}:${LIVE}`, name: "live driver" }),
      entry({ pid: 302, owner: `r-20200101-000000:${DEAD}`, name: "other run" }),
      entry({ pid: 303, owner: null, name: "unmarked" }),
      entry({ pid: 304, owner: `${RUN}:${DEAD}`, zombie: true, name: "zombie" }),
    ];
    const { io, killed } = fakeIo(list);
    const result = cleanup(io, deadDriverSet(match), "resume");
    expect(killed).toEqual([200, 201, 202]);
    expect(cleanupRecord(result, "base-check", AT)).toMatchObject({ step: "base-check", when: "resume", count: 3, failed: 0 });
  });

  it("list2-4 kill -9: no process of a dead driver gives no record", () => {
    const { io, killed } = fakeIo([entry({ pid: 300, owner: `${RUN}:${SELF}` })]);
    const result = cleanup(io, deadDriverSet(match), "resume");
    expect(killed).toEqual([]);
    expect(cleanupRecord(result, "base-check", AT)).toBeNull();
  });
});
