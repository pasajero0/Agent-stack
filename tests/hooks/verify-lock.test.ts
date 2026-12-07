// Q1: verify writes one line per lock acquire and release to verify.log (pid, time, task ids), and a run never
// releases a lock whose owner file names another run.
import { afterAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { cleanupProjects, deployHarness, git, patchGates, write } from "./fixture.js";

afterAll(cleanupProjects);

interface Task {
  id: string;
  verify: string;
  passes: boolean;
}

function stage(tasks: Task[], allowed: string[]): string {
  const dir = deployHarness();
  patchGates(dir, { codeBy: "anyone" });
  const gates = JSON.parse(readFileSync(join(dir, ".claude/gates.json"), "utf-8")) as { run?: Record<string, unknown> };
  patchGates(dir, { run: { ...(gates.run ?? {}), allowedCommands: allowed } });
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# demo\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", "A0-work");
  write(dir, ".claude/tmp/A0/subtasks.json", JSON.stringify({ stage: "A0", tasks }, null, 2));
  return dir;
}

function verify(dir: string, ...args: string[]) {
  const r = spawnSync("/bin/bash", [join(dir, ".claude/bin/verify"), ...args], { cwd: dir, encoding: "utf-8" });
  return { code: r.status, out: r.stdout + r.stderr };
}

const logOf = (dir: string): string[] =>
  readFileSync(join(dir, ".claude/tmp/A0/verify.log"), "utf-8").split(/\r?\n/);
const TIME = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z";

describe("verify: the lock lines in verify.log", () => {
  it("Q1: one acquire line and one release line, with the same pid, the time and the task ids", () => {
    const dir = stage(
      [
        { id: "T1", verify: "true", passes: false },
        { id: "T2", verify: "true", passes: false },
      ],
      ["true"]
    );
    const r = verify(dir, "T1", "T2");
    expect(r.code, r.out).toBe(0);
    const lines = logOf(dir);
    const acquire = lines.filter((l) => l.startsWith("lock acquire:"));
    const release = lines.filter((l) => l.startsWith("lock release:"));
    expect(acquire, lines.join("\n")).toHaveLength(1);
    expect(release, lines.join("\n")).toHaveLength(1);
    const re = new RegExp(`^lock (acquire|release): pid (\\d+), ${TIME}, tasks T1 T2$`);
    const pidA = re.exec(acquire[0] ?? "")?.[2];
    const pidR = re.exec(release[0] ?? "")?.[2];
    expect(pidA, acquire[0]).toBeDefined();
    expect(pidR, release[0]).toBe(pidA);
    // The acquire line comes before the run's header; the release line is the last line of the run.
    expect(lines.indexOf(acquire[0] ?? "")).toBeLessThan(lines.findIndex((l) => l.startsWith("=== verify")));
    expect(lines.filter((l) => l !== "").at(-1)).toBe(release[0]);
    expect(existsSync(join(dir, ".claude/tmp/A0/.verify.lock"))).toBe(false);
  });

  it("Q1: a run does not release a lock whose owner file names another pid, and logs it as kept", () => {
    // The task's verify overwrites the owner file, as if another run had taken the lock.
    const dir = stage([{ id: "T1", verify: "cp other-owner .claude/tmp/A0/.verify.lock/owner", passes: false }], ["cp"]);
    write(dir, "other-owner", "999999\n");
    const r = verify(dir, "T1");
    expect(r.code, r.out).toBe(0);
    expect(existsSync(join(dir, ".claude/tmp/A0/.verify.lock"))).toBe(true);
    const lines = logOf(dir);
    expect(lines.some((l) => l.startsWith("lock release:")), lines.join("\n")).toBe(false);
    expect(lines.some((l) => new RegExp(`^lock kept: pid \\d+, ${TIME}, tasks T1 — the owner is pid 999999$`).test(l))).toBe(
      true
    );
  });

  it("Q1: a release that finds no owner file keeps the lock", () => {
    const dir = stage([{ id: "T1", verify: "rm .claude/tmp/A0/.verify.lock/owner", passes: false }], ["rm"]);
    const r = verify(dir, "T1");
    expect(r.code, r.out).toBe(0);
    expect(existsSync(join(dir, ".claude/tmp/A0/.verify.lock"))).toBe(true);
    const lines = logOf(dir);
    expect(lines.some((l) => l.startsWith("lock release:")), lines.join("\n")).toBe(false);
    expect(lines.some((l) => l.startsWith("lock kept:"))).toBe(true);
  });

  it("Q1: the lock is taken when mktemp fails, as in the OS sandbox", () => {
    const dir = stage([{ id: "T1", verify: "true", passes: false }], ["true"]);
    mkdirSync(join(dir, "shim"));
    writeFileSync(join(dir, "shim/mktemp"), "#!/bin/sh\necho 'mktemp: Operation not permitted' >&2\nexit 1\n", { mode: 0o755 });
    const r = spawnSync("/bin/bash", [join(dir, ".claude/bin/verify"), "T1"], {
      cwd: dir,
      encoding: "utf-8",
      env: { ...process.env, PATH: `${join(dir, "shim")}:${process.env.PATH ?? ""}` },
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(logOf(dir).some((l) => l.startsWith("lock acquire:"))).toBe(true);
  });

  it("Q1: a second run waits while the lock exists and leaves no stray folder in it", () => {
    const dir = stage([{ id: "T1", verify: "true", passes: false }], ["true"]);
    const lock = join(dir, ".claude/tmp/A0/.verify.lock");
    mkdirSync(lock);
    writeFileSync(join(lock, "owner"), "999999\n");
    const r = spawnSync("/bin/bash", ["-c", `(sleep 1; rm -rf '${lock}') & bash '${join(dir, ".claude/bin/verify")}' T1`], {
      cwd: dir,
      encoding: "utf-8",
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(existsSync(lock)).toBe(false);
  });
});
