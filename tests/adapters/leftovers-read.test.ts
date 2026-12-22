/** Process io read, unit parts with fake `ps` output (stop1 AC-17, AC-26, AC-27, AC-31). */
import type { ChildProcess } from "node:child_process";
import { execFile, execFileSync, spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", async (orig) => {
  const real = await orig<typeof import("node:child_process")>();
  return { ...real, execFile: vi.fn(), execFileSync: vi.fn(), spawn: vi.fn() };
});
vi.mock("node:fs", async (orig) => {
  const real = await orig<typeof import("node:fs")>();
  return { ...real, readFileSync: vi.fn(real.readFileSync), readdirSync: vi.fn(real.readdirSync) };
});

import { realProcesses } from "../../src/adapters/process/proc-list.js";

const LSTART = "Tue Nov  3 04:05:06 2026";
const START = "Tue Nov 3 04:05:06 2026";

const realFs = await vi.importActual<typeof import("node:fs")>("node:fs");

// node:fs and node:child_process functions are overloaded; a test double takes the loose form.
const fakeImpl = <F>(fn: (...args: never[]) => unknown): F => fn as unknown as F;

const MIB64 = 64 * 1024 * 1024;
const realPlatform = process.platform;
const setPlatform = (p: string): void => {
  Object.defineProperty(process, "platform", { value: p });
};

/** A fake `/bin/ps`: the `-E` call gets `withEnv`, the other `plain`. */
const fakePs = (withEnv: string, plain: string) =>
  fakeImpl<typeof execFileSync>((_file: string, args: readonly string[]) =>
    args.includes("-E") ? withEnv : plain,
  );

const fakeSleep = (pid: number | undefined) => {
  const child = { pid, on: vi.fn(), kill: vi.fn() };
  vi.mocked(spawn).mockReturnValue(child as unknown as ChildProcess);
  return child;
};

type AsyncCb = (err: Error | null, stdout: string, stderr: string) => void;

const psOptions = (call: number) => vi.mocked(execFileSync).mock.calls[call]?.[2];

describe("realProcesses on macOS, with a fake ps", () => {
  beforeEach(() => {
    setPlatform("darwin");
    vi.mocked(execFileSync).mockReset();
    vi.mocked(execFile).mockReset();
    vi.mocked(spawn).mockReset();
    vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  });
  afterEach(() => {
    setPlatform(realPlatform);
    vi.restoreAllMocks();
  });

  it("stop1 AC-31: read runs both ps calls with a 64 MiB buffer and the 10 s budget", () => {
    vi.mocked(execFileSync).mockImplementation(fakePs(`  7 1 7 S 00:05 ${LSTART} /bin/sleep 30 A=1`, "  7 /bin/sleep 30"));
    expect(realProcesses.read()).toEqual([
      { pid: 7, ppid: 1, pgid: 7, zombie: false, ageSec: 5, name: "sleep", owner: null, start: START },
    ]);
    const calls = vi.mocked(execFileSync).mock.calls;
    expect(calls.map((c) => [c[0], c[1]])).toEqual([
      ["/bin/ps", ["-A", "-ww", "-E", "-o", "pid=,ppid=,pgid=,state=,etime=,lstart=,command="]],
      ["/bin/ps", ["-A", "-ww", "-o", "pid=,command="]],
    ]);
    for (const i of [0, 1]) {
      expect(psOptions(i)?.maxBuffer).toBe(MIB64);
      expect(psOptions(i)?.timeout).toBe(10_000);
    }
  });

  it("stop1 AC-17: the second ps gets only the time left; none left gives ps timed out after 10 s", () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    vi.mocked(execFileSync).mockImplementation(
      fakeImpl<typeof execFileSync>(() => {
        now += 4_000;
        return "";
      }),
    );
    realProcesses.read();
    expect(psOptions(1)?.timeout).toBe(6_000);

    vi.mocked(execFileSync).mockReset();
    now = 1_000_000;
    vi.mocked(execFileSync).mockImplementation(
      fakeImpl<typeof execFileSync>(() => {
        now += 10_000;
        return "";
      }),
    );
    expect(realProcesses.read()).toEqual({ error: "ps timed out after 10 s" });
    expect(vi.mocked(execFileSync).mock.calls.length).toBe(1);
  });

  it("stop1 AC-17: read maps ps errors to the reasons", () => {
    const cases: [unknown, string][] = [
      [Object.assign(new Error("spawnSync /bin/ps ENOENT"), { code: "ENOENT" }), "ps not found"],
      [Object.assign(new Error("spawnSync /bin/ps ETIMEDOUT"), { code: "ETIMEDOUT" }), "ps timed out after 10 s"],
      [Object.assign(new Error("spawnSync /bin/ps ENOBUFS"), { code: "ENOBUFS" }), "ps output is larger than 64 MiB"],
      [Object.assign(new Error("Command failed"), { status: 1, stderr: "bad option\nusage: ps\n" }), "ps failed: bad option"],
    ];
    for (const [err, reason] of cases) {
      vi.mocked(execFileSync).mockImplementation(() => {
        throw err;
      });
      expect(realProcesses.read()).toEqual({ error: reason });
    }
  });

  it("watch1 AC-9: markCheck starts /bin/sleep 30, finds it with parent pid and start, gives null, kills it", () => {
    const child = fakeSleep(4242);
    vi.mocked(execFileSync).mockImplementation(
      fakePs(`  4242 ${process.pid} 4242 S 00:00 ${LSTART} /bin/sleep 30`, "  4242 /bin/sleep 30"),
    );
    expect(realProcesses.markCheck()).toBeNull();
    const [file, args] = vi.mocked(spawn).mock.calls[0] ?? [];
    expect(file).toBe("/bin/sleep");
    expect(args).toEqual(["30"]);
    expect(vi.mocked(execFileSync).mock.calls.length).toBe(2);
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("watch1 AC-10: macOS lstart gives start with spaces collapsed, also for a vitest title; ps gets LC_ALL=C", () => {
    vi.mocked(execFileSync).mockImplementation(
      fakePs(
        `  7 1 7 S 00:05 ${LSTART} node (vitest 9) A=1\n  8 1 8 S 00:05 Wed Dec 10 11:12:13 2026 /bin/sleep 5`,
        "  7 node (vitest 9)\n  8 /bin/sleep 5",
      ),
    );
    const list = realProcesses.read();
    expect("error" in list ? [] : list.map((e) => [e.name, e.start])).toEqual([
      ["node (vitest 9)", START],
      ["sleep", "Wed Dec 10 11:12:13 2026"],
    ]);
    for (const i of [0, 1]) expect((psOptions(i) as { env?: NodeJS.ProcessEnv })?.env?.["LC_ALL"]).toBe("C");
  });

  it("watch1 AC-21: a macOS line whose lstart is - or not in the C form is dropped", () => {
    vi.mocked(execFileSync).mockImplementation(
      fakePs(
        [
          `  7 1 7 S 00:05 ${LSTART} /bin/ok`,
          "  8 1 8 S 00:05 - - - - - /bin/dash",
          "  9 1 9 S 00:05 lun. 3 nov. 2026 04:05:06 /bin/fr",
        ].join("\n"),
        "  7 /bin/ok\n  8 /bin/dash\n  9 /bin/fr",
      ),
    );
    const list = realProcesses.read();
    expect("error" in list ? [] : list.map((e) => e.pid)).toEqual([7]);
  });

  it("watch1 AC-10: readAsync gives the same entries as read for the same fake output", async () => {
    const withEnv = `  7 1 7 S 00:05 ${LSTART} node (vitest 9) A=1`;
    vi.mocked(execFileSync).mockImplementation(fakePs(withEnv, "  7 node (vitest 9)"));
    vi.mocked(execFile).mockImplementation(
      fakeImpl<typeof execFile>((_f: string, args: readonly string[], _o: unknown, cb: AsyncCb) =>
        cb(null, args.includes("-E") ? withEnv : "  7 node (vitest 9)", ""),
      ),
    );
    const sync = realProcesses.read();
    expect(await realProcesses.readAsync()).toEqual(sync);
    expect((vi.mocked(execFile).mock.calls[0]?.[2] as { env?: NodeJS.ProcessEnv })?.env?.["LC_ALL"]).toBe("C");
  });

  it("watch1 AC-23: readAsync gives the reasons of read: timeout, ENOENT, bad option", async () => {
    const cases: [Record<string, unknown>, string, string][] = [
      [{ killed: true, signal: "SIGTERM" }, "", "ps timed out after 10 s"],
      [{ code: "ENOENT" }, "", "ps not found"],
      [{ code: 1 }, "bad option\nusage\n", "ps failed: bad option"],
    ];
    for (const [fields, stderr, reason] of cases) {
      vi.mocked(execFile).mockImplementation(
        fakeImpl<typeof execFile>((_f: string, _a: unknown, _o: unknown, cb: AsyncCb) =>
          cb(Object.assign(new Error("x"), fields), "", stderr),
        ),
      );
      expect(await realProcesses.readAsync()).toEqual({ error: reason });
    }
  });

  it("watch1 AC-23: the second macOS ps of readAsync gets only the time left", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    vi.mocked(execFile).mockImplementation(
      fakeImpl<typeof execFile>((_f: string, _a: unknown, _o: unknown, cb: AsyncCb) => {
        now += 4_000;
        cb(null, "", "");
      }),
    );
    await realProcesses.readAsync();
    const timeouts = vi.mocked(execFile).mock.calls.map((c) => (c[2] as { timeout?: number }).timeout);
    expect(timeouts).toEqual([10_000, 6_000]);
  });

  it("watch1 AC-14: markCheck gives the ps failed reason of a closed sandbox and still kills the sleep", () => {
    const child = fakeSleep(4242);
    vi.mocked(execFileSync).mockImplementation(() => {
      throw Object.assign(new Error("Command failed: /bin/ps"), {
        status: 1,
        stderr: "sysmon request failed with error: sysmond service not found\n",
      });
    });
    expect(realProcesses.markCheck()).toBe("ps failed: sysmon request failed with error: sysmond service not found");
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("watch1 AC-14: markCheck gives not visible for an entry whose parent is not the driver, and kills the sleep", () => {
    const child = fakeSleep(4242);
    vi.mocked(execFileSync).mockImplementation(
      fakePs(`  4242 1 4242 S 00:00 ${LSTART} /bin/sleep 30`, "  4242 /bin/sleep 30"),
    );
    expect(realProcesses.markCheck()).toBe("the driver's child is not visible in the process list");
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
  });

  it("watch1 AC-14: markCheck gives the no-start-time reason on Linux when field 22 is missing", () => {
    setPlatform("linux");
    const child = fakeSleep(4242);
    vi.mocked(readdirSync).mockImplementation(fakeImpl<typeof readdirSync>(() => ["4242"]));
    vi.mocked(readFileSync).mockImplementation(
      fakeImpl<typeof readFileSync>((path: string) => {
        if (path === "/proc/4242/stat") return `4242 (sleep) S ${process.pid} 4242 4242 0 -1`;
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      }),
    );
    vi.mocked(execFileSync).mockImplementation(fakeImpl<typeof execFileSync>(() => ""));
    try {
      expect(realProcesses.markCheck()).toBe("the process list gives no start time");
      expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    } finally {
      vi.mocked(readdirSync).mockImplementation(realFs.readdirSync);
      vi.mocked(readFileSync).mockImplementation(realFs.readFileSync);
    }
  });

  it("watch1 AC-14: markCheck gives sleep could not start when the sleep has no pid", () => {
    fakeSleep(undefined);
    expect(realProcesses.markCheck()).toMatch(/^sleep could not start: /);
    expect(vi.mocked(execFileSync)).not.toHaveBeenCalled();
  });
});

/** A `/proc/<pid>/stat` line: 20 fields after `)`, the 20th is `start` (omitted: the line ends before it). */
const statLine = (head: string, state: string, ppid: number, pgid: number, start?: string): string => {
  const f = [state, String(ppid), String(pgid), ...Array<string>(16).fill("0")];
  if (start !== undefined) f.push(start);
  return `${head} ${f.join(" ")}`;
};

describe("realProcesses on Linux, with a fake /proc", () => {
  const files: Record<string, string> = {
    "/proc/42/stat": statLine("42 (my) proc)", "S", 1, 40, "123456"),
    "/proc/42/cmdline": "/bin/sleep\u000030\u0000",
    "/proc/42/environ": "A=1\u0000AGENT_STACK_OWNER=r-20261128-031500:77\u0000",
    "/proc/1/stat": statLine("1 (init)", "S", 0, 1, "5"),
    "/proc/1/cmdline": "/sbin/init\u0000",
  };
  const saved = { ...files };
  beforeEach(() => {
    setPlatform("linux");
    Object.assign(files, saved);
    vi.mocked(execFileSync).mockReset();
    vi.mocked(execFile).mockReset();
    vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    vi.mocked(readdirSync).mockImplementation(
      fakeImpl<typeof readdirSync>(() => ["1", "42", "self", "abc"]),
    );
    vi.mocked(readFileSync).mockImplementation(
      fakeImpl<typeof readFileSync>((path: string) => {
        const text = files[path];
        if (text === undefined) throw Object.assign(new Error(`EACCES: ${path}`), { code: "EACCES" });
        return text;
      }),
    );
  });
  afterEach(() => {
    setPlatform(realPlatform);
    vi.restoreAllMocks();
    vi.mocked(readdirSync).mockImplementation(realFs.readdirSync);
    vi.mocked(readFileSync).mockImplementation(realFs.readFileSync);
  });

  it("stop1 AC-26: ps missing gives ageSec null; environ that cannot be read gives owner null", () => {
    vi.mocked(execFileSync).mockImplementation(() => {
      throw Object.assign(new Error("spawnSync ps ENOENT"), { code: "ENOENT" });
    });
    const list = realProcesses.read();
    expect(list).toEqual([
      { pid: 1, ppid: 0, pgid: 1, zombie: false, ageSec: null, name: "init", owner: null, start: "5" },
      { pid: 42, ppid: 1, pgid: 40, zombie: false, ageSec: null, name: "sleep", owner: "r-20261128-031500:77", start: "123456" },
    ]);
  });

  it("watch1 AC-10: field 22 is start, also when the name holds `) `; readAsync gives the same entries", async () => {
    files["/proc/42/stat"] = statLine("42 (a) b) c)", "S", 1, 40, "123456");
    vi.mocked(execFileSync).mockImplementation(fakeImpl<typeof execFileSync>(() => "   42 05:07\n"));
    vi.mocked(execFile).mockImplementation(
      fakeImpl<typeof execFile>((_f: string, _a: unknown, _o: unknown, cb: AsyncCb) => cb(null, "   42 05:07\n", "")),
    );
    const sync = realProcesses.read();
    expect("error" in sync ? [] : sync.map((e) => [e.pid, e.start])).toEqual([[1, "5"], [42, "123456"]]);
    expect(await realProcesses.readAsync()).toEqual(sync);
    expect((psOptions(0) as { env?: NodeJS.ProcessEnv })?.env?.["LC_ALL"]).toBe("C");
  });

  it("watch1 AC-21: fewer than 20 fields after ) or a 20th field abc gives start null, the entry stays", () => {
    files["/proc/42/stat"] = statLine("42 (x)", "S", 1, 40);
    files["/proc/1/stat"] = statLine("1 (init)", "S", 0, 1, "abc");
    vi.mocked(execFileSync).mockImplementation(() => {
      throw Object.assign(new Error("spawnSync ps ENOENT"), { code: "ENOENT" });
    });
    const list = realProcesses.read();
    expect("error" in list ? [] : list.map((e) => [e.pid, e.start])).toEqual([[1, null], [42, null]]);
  });

  it("stop1 AC-26: age from ps etime; a pid not in the ps output gets ageSec null", () => {
    vi.mocked(execFileSync).mockImplementation(fakeImpl<typeof execFileSync>(() => "   42 05:07\n"));
    const list = realProcesses.read();
    expect("error" in list ? [] : list.map((e) => [e.pid, e.ageSec])).toEqual([[1, null], [42, 307]]);
    expect(vi.mocked(execFileSync).mock.calls[0]?.[0]).toBe("ps");
    expect(psOptions(0)?.timeout).toBe(10_000);
    expect(psOptions(0)?.maxBuffer).toBe(MIB64);
  });

  it("stop1 AC-17: /proc that cannot be listed gives /proc cannot be read", () => {
    vi.mocked(readdirSync).mockImplementation(() => {
      throw new Error("EACCES");
    });
    expect(realProcesses.read()).toEqual({ error: "/proc cannot be read" });
  });
});

describe("realProcesses on another platform", () => {
  it("stop1 AC-27: read gives platform <name> is not supported, markCheck gives the same reason", () => {
    const real = process.platform;
    Object.defineProperty(process, "platform", { value: "win32" });
    try {
      expect(realProcesses.read()).toEqual({ error: "platform win32 is not supported" });
      expect(realProcesses.markCheck()).toBe("platform win32 is not supported");
    } finally {
      Object.defineProperty(process, "platform", { value: real });
    }
  });
});
