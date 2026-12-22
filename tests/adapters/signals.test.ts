/** driverout1 AC-14: the signal handling of the runner, on a real child process with a real process group. */
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { spawn } from "../child-env.js";

const CHILD = fileURLToPath(new URL("../helpers/signals-child.mjs", import.meta.url));
const LOADER = fileURLToPath(new URL("../helpers/ts-loader.mjs", import.meta.url));

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Polls up to `ms` for `ready`. */
async function until(ready: () => boolean, ms = 10_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ready() && Date.now() < end) await delay(25);
  return ready();
}

const children: ChildProcess[] = [];
const groups: number[] = [];
afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const closed = once(child, "exit");
    child.kill("SIGKILL");
    await closed;
  }
  for (const pid of groups.splice(0)) {
    if (alive(pid)) process.kill(pid, "SIGKILL");
  }
});

/** Starts the child in `mode` and waits for the pid of its group. */
async function start(mode: string) {
  const child = spawn(process.execPath, ["--experimental-transform-types", "--no-warnings", "--import", LOADER, CHILD, mode], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  const out = { stdout: "", stderr: "" };
  child.stdout.on("data", (c: Buffer) => {
    out.stdout += c.toString("utf8");
  });
  child.stderr.on("data", (c: Buffer) => {
    out.stderr += c.toString("utf8");
  });
  const closed = once(child, "close") as Promise<[number | null]>;
  const pid = (): number => Number(/^group (\d+)$/m.exec(out.stdout)?.[1] ?? 0);
  expect(await until(() => pid() > 1), out.stderr).toBe(true);
  groups.push(pid());
  return { child, out, closed, group: pid() };
}

describe("abortOnSignals without hooks", () => {
  it("driverout1 AC-14: the first signal aborts and kills the live groups", async () => {
    const { child, out, group } = await start("wait");
    expect(alive(group)).toBe(true);
    child.kill("SIGTERM");
    expect(await until(() => out.stdout.includes("aborted")), out.stderr).toBe(true);
    expect(await until(() => !alive(group))).toBe(true);
    await delay(200);
    expect(child.exitCode).toBeNull();
  });

  it("driverout1 AC-14: a second signal exits 1", async () => {
    const { child, out, closed } = await start("wait");
    child.kill("SIGINT");
    expect(await until(() => out.stdout.includes("aborted")), out.stderr).toBe(true);
    child.kill("SIGHUP");
    expect((await closed)[0], out.stderr).toBe(1);
  });

  it("driverout1 AC-14: dispose removes the listeners", async () => {
    const { out, closed, group } = await start("dispose");
    expect((await closed)[0], out.stderr).toBe(0);
    const counts = JSON.parse(/^listeners (.*)$/m.exec(out.stdout)?.[1] ?? "null") as Record<"before" | "installed" | "after", number[]>;
    expect(counts.installed).toEqual(counts.before.map((n) => n + 1));
    expect(counts.after).toEqual(counts.before);
    // No exit handler is left, so the exit of the child did not kill its group.
    expect(alive(group)).toBe(true);
  });

  it("driverout1 AC-14: an exit of the process and an uncaught error each kill the live groups", async () => {
    const exit = await start("exit");
    expect((await exit.closed)[0], exit.out.stderr).toBe(0);
    expect(await until(() => !alive(exit.group))).toBe(true);
    const thrown = await start("throw");
    expect((await thrown.closed)[0]).toBe(1);
    expect(thrown.out.stderr).toContain("boom in the child");
    expect(await until(() => !alive(thrown.group))).toBe(true);
  });
});
