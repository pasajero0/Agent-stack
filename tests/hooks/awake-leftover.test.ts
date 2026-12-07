/** Defect 131: the session-start hint names a leftover keep-awake. `ps` is a fake; the live pid is this test's own. */
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanupProjects, deployHarness, runHook, write } from "./fixture.js";

const ID = "r-20260101-000000";
afterEach(() => cleanupProjects());

function start(status: string, pid: number, comm: string, lockPid: number | null = null): string {
  const dir = deployHarness();
  write(dir, `.claude/tmp/runs/${ID}/run.json`, JSON.stringify({ id: ID, status }));
  write(dir, `.claude/tmp/runs/${ID}/awake.pid`, `${pid}\n`);
  if (lockPid !== null) write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id: ID, pid: lockPid }));
  write(dir, "fake/ps", `#!/bin/sh\n${comm === "" ? "exit 1" : `echo '${comm}'`}\n`);
  chmodSync(join(dir, "fake/ps"), 0o755);
  const r = runHook(dir, "session-start-context.sh", { session_id: "t", cwd: dir, source: "compact" }, { PATH: `${join(dir, "fake")}:${process.env.PATH ?? ""}` });
  expect(r.code, r.stderr).toBe(0);
  return r.stdout;
}

/** Above the largest pid of macOS and Linux: no process has it. */
const GONE = 99999999;

describe("defect 131: the session-start hint", () => {
  it("defect 131: names the pid of a leftover keep-awake and the line to stop it", () => {
    const out = start("cancelled", process.pid, "/usr/bin/caffeinate");
    expect(out).toContain(`Leftover keep-awake of run ${ID}`);
    expect(out).toContain(`outside the sandbox: kill ${process.pid}`);
  });

  it("defect 131: names a live pid that ps cannot read", () => {
    expect(start("finished", process.pid, "")).toContain(`kill ${process.pid}`);
  });

  it("defect 131: a pid that ps does not answer for is named as not checked", () => {
    const out = start("finished", process.pid, "");
    expect(out).toContain(`pid ${process.pid} was not checked`);
    expect(out).toContain("caffeinate or systemd-inhibit");
    expect(out).toContain(`ps -p ${process.pid} -o comm=`);
    expect(out).toContain(`then: kill ${process.pid}`);
    expect(out).not.toContain("Stop it outside the sandbox");
  });

  it("defect 131: a run marked running whose driver is gone is not live", () => {
    expect(start("running", process.pid, "caffeinate", GONE)).toContain(`kill ${process.pid}`);
  });

  it("defect 131: says nothing for a waiting or live run, a gone pid, or another program", () => {
    expect(start("waiting", process.pid, "caffeinate")).not.toContain("Leftover keep-awake");
    expect(start("running", process.pid, "caffeinate", process.pid)).not.toContain("Leftover keep-awake");
    expect(start("cancelled", GONE, "caffeinate")).not.toContain("Leftover keep-awake");
    expect(start("cancelled", process.pid, "node")).not.toContain("Leftover keep-awake");
  });
});
