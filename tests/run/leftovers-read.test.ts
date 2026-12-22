/** The parsers of the process list, with fake `ps` text (stop1 AC-17, AC-26, AC-31). */
import { describe, expect, it } from "vitest";

import {
  PS_MAX_BUFFER,
  etimeToAgeSec,
  markReason,
  parseLinuxStat,
  parseMacList,
  procName,
  psFailure,
  type ProcEntry,
} from "../../src/run/adapters/process/leftovers.js";

const entry = (over: Partial<ProcEntry>): ProcEntry => ({
  pid: 1, ppid: 0, pgid: 1, zombie: false, ageSec: null, name: "x", owner: null, start: "1", ...over,
});

const LSTART = "Tue Nov  3 04:05:06 2026";
const START = "Tue Nov 3 04:05:06 2026";

describe("procName: the name rule", () => {
  it("stop1 AC-17: base name of the first word, bracket title kept, arguments dropped", () => {
    expect(procName("node (vitest 2)")).toBe("node (vitest 2)");
    expect(procName("/bin/sleep 300")).toBe("sleep");
    expect(procName("node /x/vitest.mjs --token=abc")).toBe("node");
  });

  it("stop1 AC-17: at most 60 characters, control characters become ?", () => {
    expect(procName("a".repeat(100)).length).toBe(60);
    expect(procName("no\u0001de (a\u0002b)")).toBe("no?de (a?b)");
  });
});

describe("etimeToAgeSec", () => {
  it("stop1 AC-26: reads [[dd-]hh:]mm:ss", () => {
    expect(etimeToAgeSec("05:07")).toBe(307);
    expect(etimeToAgeSec("01:02:03")).toBe(3723);
    expect(etimeToAgeSec("2-01:02:03")).toBe(2 * 86400 + 3723);
  });

  it("stop1 AC-26: gives null when the age cannot be read", () => {
    expect(etimeToAgeSec("")).toBeNull();
    expect(etimeToAgeSec("-")).toBeNull();
    expect(etimeToAgeSec("abc")).toBeNull();
  });
});

describe("parseMacList: joins the two ps outputs", () => {
  const first = [
    `  10     1    10 Ss    05:07 ${LSTART} /bin/sleep 30 AGENT_STACK_OWNER=r-20261128-031500:77 HOME=/h`,
    `  11    10    10 Z     01:02:03 ${LSTART} node (vitest 2) PATH=/bin`,
    `  12     1    12 S     bad ${LSTART} node changed=1`,
    `  13     1    13 S     00:09 ${LSTART} only first AGENT_STACK_OWNER=x:1`,
  ].join("\n");
  const second = ["  10 /bin/sleep 30", "  11 node (vitest 2)", "  12 node different"].join("\n");

  it("stop1 AC-17: takes the owner from the environment part and the name from the command", () => {
    const list = parseMacList(first, second);
    expect(list.find((e) => e.pid === 10)).toEqual({
      pid: 10, ppid: 1, pgid: 10, zombie: false, ageSec: 307, name: "sleep", owner: "r-20261128-031500:77", start: START,
    });
    const z = list.find((e) => e.pid === 11);
    expect(z?.zombie).toBe(true);
    expect(z?.owner).toBeNull();
    expect(z?.ageSec).toBe(3723);
  });

  it("stop1 AC-17: owner is null when the commands differ or the pid is only in the first output", () => {
    const list = parseMacList(first, second);
    expect(list.find((e) => e.pid === 12)?.owner).toBeNull();
    expect(list.find((e) => e.pid === 13)?.owner).toBeNull();
  });

  it("stop1 AC-26: an unreadable etime gives ageSec null", () => {
    expect(parseMacList(first, second).find((e) => e.pid === 12)?.ageSec).toBeNull();
  });

  it("stop1 AC-31: parses 2 MiB of ps text whole, and the real call uses a 64 MiB buffer", () => {
    const lines1: string[] = [];
    const lines2: string[] = [];
    for (let i = 1; i <= 12000; i++) {
      const cmd = `/usr/bin/tool${i} ${"x".repeat(60)}`;
      lines1.push(`${i} 1 ${i} S 00:10 ${LSTART} ${cmd} AGENT_STACK_OWNER=o:${i} ${"E=y".repeat(30)}`);
      lines2.push(`${i} ${cmd}`);
    }
    const a = lines1.join("\n");
    expect(a.length).toBeGreaterThan(2 * 1024 * 1024);
    const list = parseMacList(a, lines2.join("\n"));
    expect(list.length).toBe(12000);
    expect(list[11999]?.owner).toBe("o:12000");
    expect(PS_MAX_BUFFER).toBe(64 * 1024 * 1024);
  });
});

describe("psFailure: the ps error mapping", () => {
  it("stop1 AC-17: not found, timed out, larger than 64 MiB", () => {
    expect(psFailure({ code: "ENOENT" })).toBe("ps not found");
    expect(psFailure({ code: "ETIMEDOUT" })).toBe("ps timed out after 10 s");
    expect(psFailure({ code: "ENOBUFS" })).toBe("ps output is larger than 64 MiB");
  });

  it("stop1 AC-17: ps failed with the first stderr line, at most 120 characters", () => {
    const err = { status: 1, stderr: "sysmon request failed with error: sysmond service not found\nmore\n" };
    expect(psFailure(err)).toBe("ps failed: sysmon request failed with error: sysmond service not found");
    expect(psFailure({ status: 1, stderr: "e".repeat(300) })).toBe(`ps failed: ${"e".repeat(120)}`);
  });
});

describe("markReason: the child match", () => {
  it("watch1 AC-9: null when the child has the driver as parent and a start time", () => {
    expect(markReason([entry({ pid: 42, ppid: 7, start: "5" })], 42, 7)).toBeNull();
  });

  it("watch1 AC-14: not visible when the pid is missing or its parent is not the driver", () => {
    const reason = "the driver's child is not visible in the process list";
    expect(markReason([entry({ pid: 421, ppid: 7 }), entry({ pid: 42, ppid: 1 })], 42, 7)).toBe(reason);
  });

  it("watch1 AC-14: no start time when the entry has start null", () => {
    expect(markReason([entry({ pid: 42, ppid: 7, start: null })], 42, 7)).toBe("the process list gives no start time");
  });
});

describe("parseLinuxStat", () => {
  it("stop1 AC-17: reads fields after the last ), the name may hold spaces and )", () => {
    expect(parseLinuxStat("123 (a) b (c) S 7 8 9 0 -1")).toEqual({ state: "S", ppid: 7, pgid: 8 });
    expect(parseLinuxStat("5 (x) Z 1 5 5")).toEqual({ state: "Z", ppid: 1, pgid: 5 });
  });

  it("stop1 AC-17: null for a broken line", () => {
    expect(parseLinuxStat("garbage")).toBeNull();
    expect(parseLinuxStat("1 (x) S")).toBeNull();
  });
});
