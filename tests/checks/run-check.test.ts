/** The cases of tests/run/checks.test.ts and check-silent.test.ts that pin src/checks/run-check.ts. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RunError } from "../../src/shared/errors.js";
import { failingText, lintRuns, runCheck } from "../../src/checks/run-check.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-checks-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** The failing lines of a red check that prints `out`. */
async function failingOf(out: string): Promise<string> {
  writeFileSync(join(dir, "out.txt"), out);
  return (await runCheck("cat out.txt; exit 1", dir, 5000)).failing ?? "";
}

const tmp = (): string => dir;

describe("runCheck", () => {
  it("v04 AC-19: reports exit 0 and output tail of a passing command", async () => {
    const r = await runCheck("echo hi", dir, 5000);
    expect(r).toMatchObject({ cmd: "echo hi", exit: 0, skipped: false });
    expect(r.tail).toContain("hi");
  });

  it("v04 AC-19: decides by exit code and keeps stderr in the tail", async () => {
    const r = await runCheck("echo oops >&2; exit 3", dir, 5000);
    expect(r.exit).toBe(3);
    expect(r.tail).toContain("oops");
  });

  it("v04 AC-19: keeps only the last 50 lines", async () => {
    const r = await runCheck("seq 1 200", dir, 5000);
    const lines = r.tail.split("\n");
    expect(lines).toHaveLength(50);
    expect(lines[0]).toBe("151");
    expect(lines[49]).toBe("200");
  });

  it("v04 AC-33: a timeout kills the command and gives non-zero exit", async () => {
    const r = await runCheck("sleep 5", dir, 200);
    expect(r.exit).not.toBe(0);
    expect(r.tail).toContain("timed out");
  });

  it("v04 AC-33: a timeout kills the whole process group, children included", async () => {
    const pidFile = join(dir, "child.pid");
    const r = await runCheck(`bash -c 'echo $$ > "${pidFile}"; sleep 30' & wait`, dir, 500);
    expect(r.exit).not.toBe(0);
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    expect(pid).toBeGreaterThan(1);
    let alive = true;
    for (let i = 0; i < 20 && alive; i++) {
      try {
        process.kill(pid, 0);
        await new Promise((res) => setTimeout(res, 50));
      } catch {
        alive = false;
      }
    }
    expect(alive).toBe(false);
  });

  it("v04 AC-56: an empty command is skipped", async () => {
    expect(await runCheck("", dir, 1000)).toMatchObject({ skipped: true, exit: 0 });
    expect((await runCheck("   ", dir, 1000)).skipped).toBe(true);
  });
});

describe("defect 60: failing lines from the whole output", () => {
  it("Q1 failing: a red check keeps a FAIL line that is above the last 50 lines", async () => {
    const r = await runCheck("echo ' FAIL  tests/a.test.ts > adds'; seq 1 80; exit 1", dir, 5000);
    expect(r.tail).not.toContain("FAIL");
    expect(r.failing).toBe(" FAIL  tests/a.test.ts > adds");
  });

  it("Q1 failing: keeps the order, drops exact repeats, knows each marker", async () => {
    const out = [
      "  × adds",
      "ok line",
      "✗ subtracts",
      "  × adds",
      "not ok 3 - divides",
      "--- FAIL: TestX (0.00s)",
      "FAILED tests/b.py::test_y",
      "a FAIL in the middle",
    ].join("\n");
    expect((await failingOf(out)).split("\n")).toEqual([
      "  × adds",
      "✗ subtracts",
      "not ok 3 - divides",
      "--- FAIL: TestX (0.00s)",
      "FAILED tests/b.py::test_y",
    ]);
  });

  it("Q1 failing: more than 40 lines are cut and the count of dropped lines is stated; a long line is cut", async () => {
    const out = Array.from({ length: 45 }, (_, i) => `FAIL t${i + 1}`).join("\n") + `\nFAIL ${"x".repeat(400)}`;
    const lines = (await failingOf(out)).split("\n");
    expect(lines).toHaveLength(41);
    expect(lines[0]).toBe("FAIL t1");
    expect(lines[39]).toBe("FAIL t40");
    expect(lines[40]).toBe("(6 more failing lines not shown)");
    expect(await failingOf(`FAIL ${"x".repeat(400)}`)).toHaveLength(300);
  });

  it("Q1 failing: ANSI colour codes do not hide a marker", async () => {
    expect(await failingOf("\x1b[31m\x1b[1m FAIL \x1b[22m\x1b[39m tests/c.test.ts")).toBe(" FAIL  tests/c.test.ts");
    expect(await failingOf("   \x1b[31m×\x1b[39m adds")).toBe("   × adds");
  });

  it("Q1 failing: output with no marker gives no lines; a green check keeps none", async () => {
    expect(await failingOf("all good\n1 passed")).toBe("");
    const green = await runCheck("echo 'FAIL looks bad'; exit 0", dir, 5000);
    expect(green.failing ?? "").toBe("");
    const red = await runCheck("echo nothing; exit 1", dir, 5000);
    expect(red.failing ?? "").toBe("");
  });

  it("Q1 failing: a timed-out check is unchanged", async () => {
    const r = await runCheck("echo 'FAIL x'; sleep 5", dir, 300);
    expect(r.timedOut).toBe(true);
    expect(r.failing ?? "").toBe("");
  });
});

describe("Q1 silent: runCheck", () => {
  it("Q1 silent: a command with no output is stopped after the silent limit, as hung and timed out", async () => {
    const started = Date.now();
    const r = await runCheck("sleep 20", tmp(), 15_000, undefined, {}, undefined, 300);
    expect(r).toMatchObject({ timedOut: true, silent: true });
    expect(r.exit).not.toBe(0);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("Q1 silent: a command that keeps printing lines runs past the silent limit", async () => {
    const r = await runCheck("for i in 1 2 3 4 5 6; do echo $i; sleep 0.3; done", tmp(), 15_000, undefined, {}, undefined, 1200);
    expect(r.exit).toBe(0);
    expect(r.timedOut).toBeUndefined();
    expect(r.silent).toBeUndefined();
  });

  it("Q1 silent: a command that keeps printing is stopped by the full limit, not as hung", async () => {
    const r = await runCheck("while :; do echo x; sleep 0.1; done", tmp(), 1500, undefined, {}, undefined, 1000);
    expect(r.timedOut).toBe(true);
    expect(r.silent).toBeUndefined();
  });

  it("Q1 silent: output without a line end is not a new line", async () => {
    const r = await runCheck("for i in $(seq 1 100); do printf .; sleep 0.1; done", tmp(), 15_000, undefined, {}, undefined, 500);
    expect(r).toMatchObject({ timedOut: true, silent: true });
  });

  it("Q1 silent: a limit of 0 turns it off", async () => {
    const r = await runCheck("sleep 0.5", tmp(), 15_000, undefined, {}, undefined, 0);
    expect(r.exit).toBe(0);
    expect(r.silent).toBeUndefined();
  });
});

describe("failingText", () => {
  it("driverout1 AC-5: the failing lines come before the last lines of the output", () => {
    expect(failingText("FAIL a", "end")).toBe("Failing tests (from the whole output):\nFAIL a\nLast lines of its output:\nend");
  });
});

describe("lintRuns", () => {
  const mkFiles = () => {
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src/a.ts"), "");
    writeFileSync(join(dir, "src/it's.ts"), "");
    writeFileSync(join(dir, "src/b.md"), "");
  };

  it("v04 AC-19: one quoted command per existing matching file", () => {
    mkFiles();
    const runs = lintRuns(
      "eslint {file}",
      ["src/a.ts", "src/it's.ts", "src/b.md", "src/gone.ts"],
      ["*.ts"],
      dir,
    );
    expect(runs).toEqual(["eslint './src/a.ts'", "eslint './src/it'\\''s.ts'"]);
  });

  it("v04 AC-19: a name starting with a dash gets ./ so it is not read as an option", () => {
    writeFileSync(join(dir, "--fix.ts"), "");
    expect(lintRuns("eslint {file}", ["--fix.ts"], ["*.ts"], dir)).toEqual(["eslint './--fix.ts'"]);
  });

  it("v04 AC-19: a quoted {file} placeholder is refused with RunError(1)", () => {
    for (const cmd of ["eslint '{file}'", 'eslint "{file}"']) {
      let thrown: unknown = null;
      try {
        lintRuns(cmd, ["a.ts"], ["*.ts"], dir);
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(RunError);
      expect(thrown instanceof RunError ? thrown.exitCode : null).toBe(1);
    }
  });

  it("v04 AC-19: without {file} the command runs once", () => {
    expect(lintRuns("pnpm lint", ["a.ts", "b.ts"], ["*.ts"], dir)).toEqual(["pnpm lint"]);
  });

  it("v04 AC-56: an empty command gives no runs", () => {
    expect(lintRuns("", ["a.ts"], ["*.ts"], dir)).toEqual([]);
  });
});
