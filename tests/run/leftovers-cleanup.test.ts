/** Scan and cleanup with a fake process io (stop1 AC-6, AC-15, AC-16, AC-24, AC-25, AC-30). */
import { describe, expect, it } from "vitest";

import {
  cleanup,
  cleanupLine,
  cleanupRecord,
  procName,
  scan,
  type ProcEntry,
  type ProcessIo,
} from "../../src/run/adapters/process/leftovers.js";
import { ownSet } from "../../src/run/adapters/process/process-watch.js";

const TOKEN = "r-20261129-120000:4242";
const OTHER = "r-20200101-000000:77";
const AT = "2026-11-29T12:00:00.000Z";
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
  it("stop1 AC-15: skips pid 1, the driver, its ancestors and zombies, also when they hold the token", () => {
    const self = process.pid;
    const list = [
      entry({ pid: 1, ppid: 0, pgid: 1 }),
      entry({ pid: 900, ppid: 1, pgid: 900 }),
      entry({ pid: 901, ppid: 900, pgid: 900 }),
      entry({ pid: self, ppid: 901, pgid: 900 }),
      entry({ pid: 500, ppid: 1, zombie: true }),
      entry({ pid: 600, ppid: self }),
    ];
    const { io } = fakeIo([list]);
    const found = scan(io, TOKEN);
    expect("error" in found ? found : found.map((e) => e.pid)).toEqual([600]);
  });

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
    expect(cleanupRecord(result, "checks:T3", AT)).toBeNull();
  });

  it("stop1 AC-15: keeps only entries whose owner holds the token exactly as one part", () => {
    const list = [
      entry({ pid: 10, owner: `${OTHER},${TOKEN}` }),
      entry({ pid: 11, owner: `${TOKEN}1` }),
      entry({ pid: 12, owner: null }),
      entry({ pid: 13, owner: OTHER }),
    ];
    const found = scan(fakeIo([list]).io, TOKEN);
    expect("error" in found ? found : found.map((e) => e.pid)).toEqual([10]);
  });

  it("stop1 AC-15: a match function picks tokens, as at --resume", () => {
    const list = [entry({ pid: 10, owner: OTHER }), entry({ pid: 11, owner: TOKEN })];
    const found = scan(fakeIo([list]).io, (t) => t === OTHER);
    expect("error" in found ? found : found.map((e) => e.pid)).toEqual([10]);
  });

  it("stop1 AC-15: a read error gives the error", () => {
    const io: ProcessIo = {
      read: () => ({ error: "ps not found" }),
      readAsync: () => Promise.resolve({ error: "ps not found" }),
      kill: () => {},
      markCheck: () => null,
    };
    expect(scan(io, TOKEN)).toEqual({ error: "ps not found" });
    expect(cleanup(io, own(), "call").error).toBe("ps not found");
  });
});

describe("cleanup: the record and the line", () => {
  it("stop1 AC-6: one found process gives one record and one line; the name hides the arguments", () => {
    const secret = "node /x/vitest.mjs --token=abc";
    const list = [
      entry({ pid: 20, name: procName(secret), ageSec: 2702 }),
      entry({ pid: 21, name: procName("node (vitest 2)"), ageSec: null }),
    ];
    const { io, killed } = fakeIo([list]);
    const result = cleanup(io, own(), "check");
    expect(killed).toEqual([20, 21]);
    const record = cleanupRecord(result, "checks:T3", AT);
    expect(record).toEqual({
      at: AT,
      step: "checks:T3",
      when: "check",
      count: 2,
      failed: 0,
      killed: [
        { name: "node", ageSec: 2702 },
        { name: "node (vitest 2)", ageSec: null },
      ],
    });
    if (!record) throw new Error("no record");
    const line = cleanupLine(record);
    expect(line).toBe(
      "Cleanup after checks:T3 (check): killed 2 leftover processes of this run: node (45:02), node (vitest 2) (?)",
    );
    expect(line).not.toContain("abc");
    expect(JSON.stringify(record)).not.toContain("abc");
  });

  it("stop1 AC-6: one process says process, in the singular", () => {
    const { io } = fakeIo([[entry({ pid: 30, ageSec: 65 })]]);
    const record = cleanupRecord(cleanup(io, own(), "call"), "implement:T4", AT);
    if (!record) throw new Error("no record");
    expect(cleanupLine(record)).toBe(
      "Cleanup after implement:T4 (call): killed 1 leftover process of this run: sleep (1:05)",
    );
  });

  it("stop1 AC-6: a cleanup that counts nothing gives no record and so no line", () => {
    const { io, killed, reads } = fakeIo([[entry({ pid: 40, owner: OTHER })]]);
    const result = cleanup(io, own(), "end");
    expect(killed).toEqual([]);
    expect(reads()).toBe(1);
    expect(cleanupRecord(result, "base-check", AT)).toBeNull();
  });

  it("stop1 AC-6: names and killed entries are in pid order", () => {
    const { io } = fakeIo([[entry({ pid: 52, name: "b" }), entry({ pid: 51, name: "a" })]]);
    const record = cleanupRecord(cleanup(io, own(), "call"), "implement:T1", AT);
    expect(record?.killed.map((k) => k.name)).toEqual(["a", "b"]);
  });
});

describe("cleanup: kill errors", () => {
  it("stop1 AC-16: an EPERM counts as failed; killed shows count − failed and could not kill", () => {
    const list = [entry({ pid: 60 }), entry({ pid: 61 }), entry({ pid: 62 })];
    const { io, killed } = fakeIo([list], (pid) => (pid === 61 ? "EPERM" : null));
    const result = cleanup(io, own(), "check");
    expect(killed).toEqual([60, 61, 62]);
    const record = cleanupRecord(result, "checks:T3", AT);
    expect(record?.count).toBe(3);
    expect(record?.failed).toBe(1);
    if (!record) throw new Error("no record");
    expect(cleanupLine(record)).toBe(
      "Cleanup after checks:T3 (check): killed 2 leftover processes of this run: sleep (0:05), sleep (0:05), sleep (0:05); could not kill 1",
    );
  });

  it("stop1 AC-16: ESRCH is not a failure; all failed gives killed 0 and the names still follow", () => {
    const { io } = fakeIo([[entry({ pid: 70 })]], () => "ESRCH");
    expect(cleanupRecord(cleanup(io, own(), "call"), "implement:T1", AT)?.failed).toBe(0);

    const bad = fakeIo([[entry({ pid: 71 })]], () => "EPERM");
    const record = cleanupRecord(cleanup(bad.io, own(), "call"), "implement:T1", AT);
    if (!record) throw new Error("no record");
    expect(record.failed).toBe(1);
    expect(cleanupLine(record)).toBe(
      "Cleanup after implement:T1 (call): killed 0 leftover processes of this run: sleep (0:05); could not kill 1",
    );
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
    const record = cleanupRecord(cleanup(io, own(), "call"), "implement:T2", AT);
    expect(killed).toEqual([90, 91]);
    expect(reads()).toBe(3);
    expect(record?.count).toBe(2);
  });

  it("stop1 AC-24: at most 3 scans in one cleanup", () => {
    const lists = [1, 2, 3, 4, 5].map((n) => [entry({ pid: 200 + n })]);
    const { io, killed, reads } = fakeIo(lists);
    const record = cleanupRecord(cleanup(io, own(), "check"), "checks:T1", AT);
    expect(reads()).toBe(3);
    expect(killed).toEqual([201, 202, 203]);
    expect(record?.count).toBe(3);
  });
});

describe("cleanup: caps", () => {
  it("stop1 AC-25: more than 5 gives 5 names and and <m> more; more than 20 keeps 20 killed and the full count", () => {
    const list = Array.from({ length: 25 }, (_, i) => entry({ pid: 300 + i, name: `node (vitest ${i + 2})`, ageSec: 2701 }));
    const { io } = fakeIo([list.slice().reverse()]);
    const record = cleanupRecord(cleanup(io, own(), "check"), "checks:T3", AT);
    if (!record) throw new Error("no record");
    expect(record.count).toBe(25);
    expect(record.killed.length).toBe(20);
    expect(record.killed[0]?.name).toBe("node (vitest 2)");
    expect(record.killed[19]?.name).toBe("node (vitest 21)");
    expect(cleanupLine(record)).toBe(
      "Cleanup after checks:T3 (check): killed 25 leftover processes of this run: node (vitest 2) (45:01), " +
        "node (vitest 3) (45:01), node (vitest 4) (45:01), node (vitest 5) (45:01), node (vitest 6) (45:01) and 20 more",
    );
  });

  it("stop1 AC-25: exactly 5 gives no and more", () => {
    const list = Array.from({ length: 5 }, (_, i) => entry({ pid: 400 + i }));
    const record = cleanupRecord(cleanup(fakeIo([list]).io, own(), "call"), "implement:T1", AT);
    if (!record) throw new Error("no record");
    expect(cleanupLine(record)).not.toContain("more");
  });
});

describe("cleanup: the killed group", () => {
  it("stop1 AC-30: an entry in the killed group gets SIGKILL but is not counted", () => {
    const list = [entry({ pid: 501, pgid: 500 }), entry({ pid: 600, pgid: 600 })];
    const { io, killed } = fakeIo([list]);
    const record = cleanupRecord(cleanup(io, own(), "check", 500), "checks:T3", AT);
    expect(killed).toEqual([501, 600]);
    expect(record?.count).toBe(1);
    expect(record?.killed.map((k) => k.ageSec)).toEqual([5]);
  });

  it("stop1 AC-30: a cleanup that finds only group entries gives no record", () => {
    const list = [entry({ pid: 501, pgid: 500 }), entry({ pid: 502, pgid: 500 })];
    const { io, killed } = fakeIo([list]);
    const record = cleanupRecord(cleanup(io, own(), "call", 500), "implement:T1", AT);
    expect(killed).toEqual([501, 502]);
    expect(record).toBeNull();
  });
});
