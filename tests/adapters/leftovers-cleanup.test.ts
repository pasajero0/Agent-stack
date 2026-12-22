/** Cleanup by the own process set with a fake process io (stop1 AC-6, AC-15, AC-16, AC-24, AC-30). */
import { describe, expect, it } from "vitest";

import { cleanup, type ProcessIo } from "../../src/adapters/process/leftovers.js";
import { ownSet } from "../../src/adapters/process/process-watch.js";
import type { ProcEntry } from "../../src/adapters/process/proc-types.js";

const TOKEN = "r-20261129-120000:4242";
const OTHER = "r-20200101-000000:77";
/** A fresh own process set whose child is in no list, so entries join by the mark rule (the token). */
const own = () => ownSet(99999, TOKEN);

const entry =(over: Partial<ProcEntry>): ProcEntry => ({
  pid: 100, ppid: 1, pgid: 100, zombie: false, ageSec: 5, name: "sleep", owner: TOKEN, start: "1", ...over,
});

/** A fake io: each read gives the next list (the last one repeats); kill records the pid or throws. */
function fakeIo(lists: ProcEntry[][], killError: (pid: number) => string | null = () => null) {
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
      const code = killError(pid);
      if (code) throw Object.assign(new Error(`kill ${code}`), { code });
    },
    markCheck: () => null,
  };
  return { io, killed, reads: () => reads };
}

describe("scan: what a scan keeps", () => {
  it("stop1 AC-15: cleanup signals none of them", () => {
    const self = process.pid;
    const list = [
      entry({ pid: 1, ppid: 0, pgid: 1 }),
      entry({ pid: 900, ppid: 1, pgid: 900 }),
      entry({ pid: self, ppid: 900, pgid: 900 }),
      entry({ pid: 500, ppid: 1, zombie: true }),
    ];
    const { io, killed } = fakeIo([list]);
    const result = cleanup(io, own(), "check");
    expect(killed).toEqual([]);
    expect(result.counted).toEqual([]);
  });

  it("stop1 AC-15: a read error gives the error", () => {
    const io: ProcessIo = {
      read: () => ({ error: "ps not found" }),
      readAsync: () => Promise.resolve({ error: "ps not found" }),
      kill: () => {},
      markCheck: () => null,
    };
    expect(cleanup(io, own(), "call").error).toBe("ps not found");
  });
});

describe("cleanup: the record and the line", () => {
  it("stop1 AC-6: a cleanup that counts nothing gives no record and so no line", () => {
    const { io, killed, reads } = fakeIo([[entry({ pid: 40, owner: OTHER })]]);
    const result = cleanup(io, own(), "end");
    expect(killed).toEqual([]);
    expect(reads()).toBe(1);
    expect(result.counted).toEqual([]);
  });

  it("stop1 AC-6: names and killed entries are in pid order", () => {
    const { io } = fakeIo([[entry({ pid: 52, name: "b" }), entry({ pid: 51, name: "a" })]]);
    const result = cleanup(io, own(), "call");
    expect(result.counted.map((e) => e.name)).toEqual(["a", "b"]);
  });
});

describe("cleanup: kill errors", () => {
  it("stop1 AC-16: an EPERM counts as failed; killed shows count − failed and could not kill", () => {
    const list = [entry({ pid: 60 }), entry({ pid: 61 }), entry({ pid: 62 })];
    const { io, killed } = fakeIo([list], (pid) => (pid === 61 ? "EPERM" : null));
    const result = cleanup(io, own(), "check");
    expect(killed).toEqual([60, 61, 62]);
    expect(result.counted).toHaveLength(3);
    expect(result.failed).toBe(1);
  });

  it("stop1 AC-16: ESRCH is not a failure; all failed gives killed 0 and the names still follow", () => {
    const { io } = fakeIo([[entry({ pid: 70 })]], () => "ESRCH");
    expect(cleanup(io, own(), "call").failed).toBe(0);

    const bad = fakeIo([[entry({ pid: 71 })]], () => "EPERM");
    const result = cleanup(bad.io, own(), "call");
    expect(result.counted).toHaveLength(1);
    expect(result.failed).toBe(1);
  });

  it("stop1 AC-16: a failed pid that shows again is not a new pid, so the cleanup stops", () => {
    const { io, killed, reads } = fakeIo([[entry({ pid: 80 })]], () => "EPERM");
    cleanup(io, own(), "call");
    expect(killed).toEqual([80]);
    expect(reads()).toBe(2);
  });
});

describe("cleanup: more scans", () => {
  it("stop1 AC-24: a child started after the kill is found in the next scan and counted in one record", () => {
    const first = [entry({ pid: 90 })];
    const second = [entry({ pid: 90 }), entry({ pid: 91, ppid: 90 })];
    const third = [entry({ pid: 91, ppid: 90 })];
    const { io, killed, reads } = fakeIo([first, second, third]);
    const result = cleanup(io, own(), "call");
    expect(killed).toEqual([90, 91]);
    expect(reads()).toBe(3);
    expect(result.counted).toHaveLength(2);
  });

  it("stop1 AC-24: at most 3 scans in one cleanup", () => {
    const lists = [1, 2, 3, 4, 5].map((n) => [entry({ pid: 200 + n })]);
    const { io, killed, reads } = fakeIo(lists);
    const result = cleanup(io, own(), "check");
    expect(reads()).toBe(3);
    expect(killed).toEqual([201, 202, 203]);
    expect(result.counted).toHaveLength(3);
  });
});

describe("cleanup: the killed group", () => {
  it("stop1 AC-30: an entry in the killed group gets SIGKILL but is not counted", () => {
    const list = [entry({ pid: 501, pgid: 500 }), entry({ pid: 600, pgid: 600 })];
    const { io, killed } = fakeIo([list]);
    const result = cleanup(io, own(), "check", 500);
    expect(killed).toEqual([501, 600]);
    expect(result.counted).toHaveLength(1);
    expect(result.counted.map((e) => e.ageSec)).toEqual([5]);
  });

  it("stop1 AC-30: a cleanup that finds only group entries gives no record", () => {
    const list = [entry({ pid: 501, pgid: 500 }), entry({ pid: 502, pgid: 500 })];
    const { io, killed } = fakeIo([list]);
    const result = cleanup(io, own(), "call", 500);
    expect(killed).toEqual([501, 502]);
    expect(result.counted).toEqual([]);
  });
});
