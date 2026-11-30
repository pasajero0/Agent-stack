/** The own process set and cleanup by the set, with fake readings (watch1 AC-2, AC-3, AC-11, AC-12, AC-13, AC-17, AC-18). */
import { describe, expect, it } from "vitest";

import { cleanup, cleanupRecord, type ProcEntry, type ProcessIo } from "../../src/run/leftovers.js";
import { ownSet } from "../../src/run/process-watch.js";

const DRIVER = process.pid;
const TOKEN = `r-20261130-120000:${DRIVER}`;
const OTHER = "r-20200101-000000:7";
const CHILD = 5000;
const S = "Tue Nov 3 04:05:06 2026";
const AT = "2026-11-30T12:00:00.000Z";

const entry = (over: Partial<ProcEntry>): ProcEntry => ({
  pid: CHILD, ppid: DRIVER, pgid: CHILD, zombie: false, ageSec: 5, name: "node", owner: null, start: S, ...over,
});

/** A fake io: each read gives the next list (the last one repeats); kill records the pid. */
function fakeIo(lists: ProcEntry[][]) {
  const killed: number[] = [];
  let reads = 0;
  const io: ProcessIo = {
    read() {
      const list = lists[Math.min(reads, lists.length - 1)] ?? [];
      reads++;
      return list;
    },
    readAsync() {
      return Promise.resolve(this.read());
    },
    kill(pid) {
      killed.push(pid);
    },
    markCheck: () => null,
  };
  return { io, killed, reads: () => reads };
}

const pids = (list: { pid: number }[]) => list.map((e) => e.pid);

describe("ownSet: the three rules", () => {
  it("watch1 AC-2: the child rule adds the spawned child with its pid and start time", () => {
    const set = ownSet(CHILD, TOKEN);
    const joined = set.add([entry({})]);
    expect(pids(joined)).toEqual([CHILD]);
    expect(set.members()).toEqual([{ pid: CHILD, start: S }]);
  });

  it("watch1 AC-2: the mark rule adds an entry that holds the own token among its tokens; another token alone does not", () => {
    const set = ownSet(CHILD, TOKEN);
    const joined = set.add([
      entry({ pid: 6001, ppid: 1, owner: `${OTHER},${TOKEN}` }),
      entry({ pid: 6002, ppid: 1, owner: OTHER }),
    ]);
    expect(pids(joined)).toEqual([6001]);
    expect(set.members()).toEqual([{ pid: 6001, start: S }]);
  });

  it("watch1 AC-2: the parent rule adds a grandchild and its child that appear first in the same reading", () => {
    const set = ownSet(CHILD, TOKEN);
    const joined = set.add([
      entry({ pid: 5002, ppid: 5001, start: "c" }),
      entry({ pid: 5001, ppid: CHILD, start: "b" }),
      entry({}),
    ]);
    expect(pids(joined).sort()).toEqual([CHILD, 5001, 5002]);
    expect(set.members()).toContainEqual({ pid: 5002, start: "c" });
  });

  it("watch1 AC-2: an entry already in the set is not added again", () => {
    const set = ownSet(CHILD, TOKEN);
    set.add([entry({})]);
    expect(set.add([entry({})])).toEqual([]);
    expect(set.members()).toHaveLength(1);
  });

  it("watch1 AC-12: a sibling with parent pid = driver and the same name is not added, and cleanup leaves it alive", () => {
    const set = ownSet(CHILD, TOKEN);
    const reading = [entry({}), entry({ pid: 5003 })];
    expect(pids(set.add(reading))).toEqual([CHILD]);
    const { io, killed } = fakeIo([reading]);
    cleanup(io, set, "call");
    expect(killed).toEqual([CHILD]);
  });

  it("watch1 AC-13: a protected pid, a zombie and an entry with start null never join, also with the own token", () => {
    const set = ownSet(CHILD, TOKEN);
    const reading = [
      entry({ pid: 1, ppid: 0, pgid: 1, owner: TOKEN }),
      entry({ pid: 900, ppid: 1, pgid: 900, owner: TOKEN }),
      entry({ pid: DRIVER, ppid: 900, pgid: 900, owner: TOKEN }),
      entry({ zombie: true, owner: TOKEN }),
      entry({ pid: 6010, ppid: 1, owner: TOKEN, start: null }),
      entry({ pid: 6011, ppid: CHILD, start: null }),
    ];
    expect(set.add(reading)).toEqual([]);
    expect(set.members()).toEqual([]);
    const { io, killed } = fakeIo([reading]);
    const result = cleanup(io, set, "check");
    expect(killed).toEqual([]);
    expect(cleanupRecord(result, "checks:T3", AT)).toBeNull();
  });
});

describe("cleanup by the own process set", () => {
  it("watch1 AC-3: an entry stays after its parent died and its name changed; cleanup kills and counts it", () => {
    const set = ownSet(CHILD, TOKEN);
    set.add([entry({}), entry({ pid: 5001, ppid: CHILD, start: "g" })]);
    const later = [entry({ pid: 5001, ppid: 1, pgid: 5001, start: "g", name: "node (vitest 9)" })];
    set.add(later);
    expect(set.members()).toContainEqual({ pid: 5001, start: "g" });
    const { io, killed } = fakeIo([later]);
    const result = cleanup(io, set, "check", CHILD);
    expect(killed).toEqual([5001]);
    const record = cleanupRecord(result, "checks:T3", AT);
    expect(record?.count).toBe(1);
    expect(record?.killed).toEqual([{ name: "node (vitest 9)", ageSec: 5 }]);
  });

  it("watch1 AC-11: a set pid with another start time is not signalled, not counted, and brings no child in", () => {
    const set = ownSet(4999, TOKEN);
    set.add([entry({ pid: 7000, ppid: 1, owner: TOKEN, start: "Tue Nov 3 04:05:06 2026" })]);
    const reading = [
      entry({ pid: 7000, ppid: 1, start: "Tue Nov 3 05:00:00 2026" }),
      entry({ pid: 7001, ppid: 7000, start: "Tue Nov 3 05:00:01 2026" }),
    ];
    const { io, killed } = fakeIo([reading]);
    const result = cleanup(io, set, "call");
    expect(killed).toEqual([]);
    expect(result.counted).toEqual([]);
    expect(set.members()).toEqual([{ pid: 7000, start: "Tue Nov 3 04:05:06 2026" }]);
  });

  it("watch1 AC-17: a child that a killed entry started joins by its zombie parent in the next reading and is counted", () => {
    const set = ownSet(CHILD, TOKEN);
    const first = [entry({})];
    const second = [entry({ zombie: true }), entry({ pid: 5001, ppid: CHILD, start: "b", name: "sh" })];
    const third = [entry({ pid: 5001, ppid: CHILD, start: "b", zombie: true })];
    const { io, killed, reads } = fakeIo([first, second, third]);
    const record = cleanupRecord(cleanup(io, set, "call"), "implement:T2", AT);
    expect(killed).toEqual([CHILD, 5001]);
    expect(reads()).toBe(3);
    expect(record?.count).toBe(2);
    expect(record?.killed.map((k) => k.name)).toEqual(["node", "sh"]);
  });

  it("watch1 AC-17: an alive parent counts too; names and ages come from the latest reading", () => {
    const set = ownSet(CHILD, TOKEN);
    const first = [entry({ ageSec: 5 })];
    const second = [entry({ ageSec: 7, name: "node (x)" }), entry({ pid: 5001, ppid: CHILD, start: "b" })];
    const { io, killed, reads } = fakeIo([first, second, second]);
    const result = cleanup(io, set, "call");
    expect(killed).toEqual([CHILD, 5001]);
    expect(reads()).toBe(3);
    expect(result.counted.map((e) => [e.pid, e.name, e.ageSec])).toEqual([
      [CHILD, "node (x)", 7],
      [5001, "node", 5],
    ]);
  });

  it("watch1 AC-17: at most 3 readings in one cleanup", () => {
    const set = ownSet(CHILD, TOKEN);
    const lists = [1, 2, 3, 4].map((n) => [entry({ pid: 8000 + n, ppid: 1, owner: TOKEN })]);
    const { io, killed, reads } = fakeIo(lists);
    cleanup(io, set, "check");
    expect(reads()).toBe(3);
    expect(killed).toEqual([8001, 8002, 8003]);
  });

  it("watch1 AC-18: a set entry in the killed group gets SIGKILL and is not counted", () => {
    const set = ownSet(CHILD, TOKEN);
    const reading = [entry({ pgid: CHILD }), entry({ pid: 5001, ppid: CHILD, pgid: 5001, start: "b" })];
    const { io, killed } = fakeIo([reading]);
    const record = cleanupRecord(cleanup(io, set, "check", CHILD), "checks:T3", AT);
    expect(killed).toEqual([CHILD, 5001]);
    expect(record?.count).toBe(1);
  });

  it("watch1 AC-18: a cleanup that finds only entries of the killed group gives no record", () => {
    const set = ownSet(CHILD, TOKEN);
    const reading = [entry({ pgid: CHILD }), entry({ pid: 5001, ppid: CHILD, pgid: CHILD, start: "b" })];
    const { io, killed } = fakeIo([reading]);
    const record = cleanupRecord(cleanup(io, set, "call", CHILD), "implement:T1", AT);
    expect(killed).toEqual([CHILD, 5001]);
    expect(record).toBeNull();
  });
});
