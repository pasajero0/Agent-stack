/**
 * Defect 134: a base check that is red only because tests hit their time limit waits for the load to fall and runs once
 * more. The check is a script that prints what vitest prints; the load source is a fake.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import type { LoadIo } from "../../src/run/adapters/load/load-source.js";
import { onlyTestTimeouts } from "../../src/run/core/rules/test-timeouts.js";
import { DESC, impl, makeFakeExecutable, quickRepo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const timeout = (name: string, type = "TestTimeoutError"): string =>
  [` FAIL  |fast| tests/a.test.ts > ${name}`, `${type}: Test timed out in 5000ms.`, 'If this is a long-running test, pass "testTimeout".', ""].join("\n");
const assertion = (name: string): string => [` FAIL  tests/a.test.ts > ${name}`, "AssertionError: expected 1 to be 2", ""].join("\n");
const report = (count: number, ...blocks: string[]): string =>
  [
    "   × slow one 5001ms",
    `⎯⎯⎯⎯⎯⎯⎯ Failed Tests ${count} ⎯⎯⎯⎯⎯⎯⎯`,
    "",
    ...blocks.flatMap((b, i) => [b, `⎯⎯⎯⎯⎯⎯⎯⎯[${i + 1}/${blocks.length}]⎯`, ""]),
    " Test Files  1 failed (1)",
    `      Tests  ${count} failed (${count})`,
  ].join("\n");

const TIMEOUTS = report(2, timeout("slow one"), timeout("slow two"));
const MIXED = report(2, timeout("slow one"), assertion("wrong"));

// allow1: the check lives in a script file in .git/; its command is in the default allow list.
const CMD = "bash .git/check.sh";

/**
 * Run N of the check prints `.git/outN` and is red; with `.git/hangN` it hangs; else it is green. Each run logs its
 * arguments.
 */
function checkRepo(outputs: string[], cmd = CMD, run: Record<string, unknown> = {}): Repo {
  const r = quickRepo({ test: cmd, run: { maxLoad: 40, loadResume: 20, loadWarn: 30, ...run } });
  write(r.dir, ".git/check.sh", 'echo "run $*" >> .git/runs\nn=$(wc -l < .git/runs | tr -d " ")\nif [ -f ".git/hang$n" ]; then sleep 30; fi\nif [ -f ".git/out$n" ]; then cat ".git/out$n"; exit 1; fi\n');
  outputs.forEach((o, i) => write(r.dir, `.git/out${i + 1}`, `${o}\n`));
  r.script([impl({ writes: { "notes.txt": "n\n" } })]);
  return r;
}

const runs = (r: Repo): string[] =>
  existsSync(join(r.dir, ".git/runs")) ? readFileSync(join(r.dir, ".git/runs"), "utf8").trim().split("\n") : [];

/** `high` until the wait has slept `lowAfter` times (never when null), then 5. Sleeps cost no time. */
function fakeLoad(high: number, lowAfter: number | null): LoadIo & { slept: number } {
  const io = {
    slept: 0,
    read: (): number => (lowAfter !== null && io.slept >= lowAfter ? 5 : high),
    sleep: async (): Promise<void> => {
      io.slept += 1;
    },
    minuteMs: 60_000,
    pollMs: 30_000,
    holdMs: 120_000,
  };
  return io;
}

const start = (r: Repo, load: LoadIo = fakeLoad(5, null)): Promise<number> =>
  startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC, load, awake: () => () => undefined });

describe("defect 134: one rerun of a base check red by test time limits only", () => {
  it("defect 134: timeouts only, then green: one rerun and the run goes on with one attempt", async () => {
    const r = checkRepo([TIMEOUTS]);
    const io = fakeLoad(5, null);
    expect(await start(r, io), text(r)).toBe(0);
    expect(r.run().status).toBe("finished");
    expect(r.run().tasks[0]?.attempts).toBe(1);
    // base-check twice and the task's check once.
    expect(runs(r).length).toBe(3);
    expect(io.slept).toBe(0);
    expect(text(r)).toContain("base-check: every failed test hit a time limit");
    expect(text(r)).toContain(`check rerun · ${CMD}`);
  });

  it("defect 134: the rerun waits until the load is under run.loadResume, also below run.maxLoad", async () => {
    const r = checkRepo([TIMEOUTS]);
    const io = fakeLoad(25, 2);
    expect(await start(r, io), text(r)).toBe(0);
    expect(io.slept).toBe(2);
    expect(text(r)).toContain("is below run.loadResume 20");
  });

  it("defect 134: a load that stays high for holdMs stops at gate:limit (load) without a rerun", async () => {
    const r = checkRepo([TIMEOUTS]);
    const io = fakeLoad(25, null);
    const code = await startRun({ ...r.opts(), mode: "task", description: DESC, load: io, awake: () => () => undefined });
    expect(code, text(r)).toBe(3);
    expect(io.slept).toBe(4);
    expect(runs(r).length).toBe(1);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("load");
    expect(run.returnTo).toBe("base-check");
    expect(run.loadStop).toMatchObject({ load: 25, maxLoad: 40, loadResume: 20, waitedSec: 120 });
    expect(text(r)).toContain("the base check is not rerun; the run stops at gate:limit (load)");
    expect(r.logged().length).toBe(0);
  });

  it("defect 134: a rerun that runs past the check limit says the base check was rerun after timeouts", async () => {
    const r = checkRepo([TIMEOUTS], CMD, { checkTimeoutMin: 0.05 });
    write(r.dir, ".git/hang2", "");
    expect(await start(r), text(r)).toBe(1);
    expect(runs(r).length).toBe(2);
    expect(text(r)).toMatch(/timed out after 0\.05 min \(checkTimeoutMin\)\. The base check was rerun after timeouts\./);
    expect(r.run().next).toBe("base-check");
  });

  it("defect 134: the rerun of a vitest command has the valve", async () => {
    const r = checkRepo([TIMEOUTS], `${CMD} vitest`);
    expect(await start(r), text(r)).toBe(0);
    expect(runs(r).slice(0, 2)).toEqual(["run vitest --maxWorkers=2", "run vitest --maxWorkers=2"]);
  });

  it("defect 134: a timeout plus an assertion failure is not rerun", async () => {
    const r = checkRepo([MIXED]);
    expect(await start(r), text(r)).toBe(1);
    expect(runs(r).length).toBe(1);
    expect(text(r)).toContain("so the base is red");
    expect(text(r)).not.toContain("rerun");
    expect(r.run().next).toBe("base-check");
  });

  it("defect 134: two timeout reds stop, name the rerun and show the second output", async () => {
    const r = checkRepo([TIMEOUTS, report(1, timeout("second run only")), TIMEOUTS]);
    expect(await start(r), text(r)).toBe(1);
    expect(runs(r).length).toBe(2);
    expect(text(r)).toMatch(/so the base is red\. It was rerun once/);
    expect(text(r)).toContain("second run only");
    expect(r.run().next).toBe("base-check");
  });
});

describe("defect 134: onlyTestTimeouts", () => {
  it("defect 134: true for timeouts only, with colours, CRLF, the older error name and grouped names", () => {
    expect(onlyTestTimeouts(TIMEOUTS)).toBe(true);
    expect(onlyTestTimeouts(report(1, timeout("a", "Error")))).toBe(true);
    expect(onlyTestTimeouts(TIMEOUTS.replace(/FAIL/g, "\u001b[41mFAIL\u001b[0m").replace(/\n/g, "\r\n"))).toBe(true);
    expect(onlyTestTimeouts(report(2, ` FAIL  tests/a.test.ts > one\n${timeout("two")}`))).toBe(true);
  });

  it("defect 134: false for any other failure, and when it cannot tell", () => {
    expect(onlyTestTimeouts(MIXED)).toBe(false);
    expect(onlyTestTimeouts("FAIL  tests/a.test.ts > one\nTest timed out in 5000ms.")).toBe(false);
    // A failed test is missing from the output.
    expect(onlyTestTimeouts(report(3, timeout("a")))).toBe(false);
    expect(onlyTestTimeouts(report(1, timeout("a").replace("Test timed out", "Hook timed out")))).toBe(false);
    expect(onlyTestTimeouts(`⎯⎯ Failed Suites 1 ⎯⎯\n FAIL  tests/b.test.ts\nError: boom\n${TIMEOUTS}`)).toBe(false);
    expect(onlyTestTimeouts(`${TIMEOUTS}\n⎯⎯⎯ Unhandled Errors ⎯⎯⎯\nError: boom`)).toBe(false);
    expect(onlyTestTimeouts(`${TIMEOUTS}\n     Errors  1 error`)).toBe(false);
  });
});
