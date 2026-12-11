/** Q1: the driver says what a check does: two lines around it, a rerun, the final check, and a heartbeat. */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { checkName, checkResult } from "../../src/run/blocks/check/driver-check.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { Progress } from "../../src/run/adapters/run/progress.js";
import { runDir } from "../../src/run/core/run-file/store.js";
import { DESC, impl, makeFakeExecutable, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => {
  cleanupProjects();
  vi.useRealTimers();
});

const RUN_ID = "r-20261130-120000";
const logOf =(dir: string, id: string): string => readFileSync(join(runDir(dir, id), "progress.log"), "utf8");

describe("lines around a check (v04 AC-78, AC-79)", () => {
  it("Q1 AC-78: a check has a start line and an end line, in the output and in progress.log", async () => {
    const r = repo({ test: "true", lint: "" });
    r.script([impl({ writes: { "notes.txt": "n\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const t = text(r);
    expect(t).toMatch(/^check · true$/m);
    expect(t).toMatch(/^ {3}check: ok in \d+s$/m);
    const log = logOf(r.dir, r.run().id);
    expect(log).toMatch(/\tcheck · true\n/);
    expect(log).toMatch(/\tcheck: ok in \d+s\n/);
  });

  it("Q1 AC-78: with more than one command the line has the number and the count", async () => {
    const r = repo({ test: "true", lint: "true", extra: { lintMatch: ["*.md"] } });
    r.script([impl({ writes: { "notes.md": "n\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const t = text(r);
    expect(t).toMatch(/^check 1\/2 · true$/m);
    expect(t).toMatch(/^ {3}check 1\/2: ok in \d+s$/m);
    expect(t).toMatch(/^check 2\/2 · true$/m);
  });

  it("Q1 AC-78: a red check is rerun with its own two lines, and the rerun says so", async () => {
    const r = repo({ test: "bash .git/check.sh" });
    write(r.dir, ".git/check.sh", "if [ -f .git/flaky ]; then rm .git/flaky; exit 3; fi\n");
    r.script([impl({ writes: { "notes.txt": "n\n", ".git/flaky": "" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const t = text(r);
    expect(t).toMatch(/^ {3}check: red \(exit 3\) in \d+s$/m);
    expect(t).toMatch(/^check rerun · bash \.git\/check\.sh$/m);
    expect(t).toMatch(/^ {3}check rerun: ok in \d+s$/m);
  });

  it("Q1 AC-78: an empty command is skipped with no line", async () => {
    const r = repo({ test: "", lint: "" });
    r.script([impl({ writes: { "notes.txt": "n\n" } })]);
    await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC });
    expect(text(r)).not.toMatch(/^ *check/m);
    expect(logOf(r.dir, r.run().id)).not.toMatch(/\tcheck[ :]/);
  });

  it("Q1 AC-78: the names: the final check, the number, the rerun; the results: ok, red, timed out, aborted", () => {
    expect(checkName({ final: true })).toBe("final check");
    expect(checkName({ number: 2, count: 3 })).toBe("check 2/3");
    expect(checkName({ number: 1, count: 1 })).toBe("check");
    expect(checkName({ number: 2, count: 3, rerun: true })).toBe("check 2/3 rerun");
    const base = { cmd: "x", skipped: false, tail: "" };
    expect(checkResult({ ...base, exit: 0 })).toBe("ok");
    expect(checkResult({ ...base, exit: 4 })).toBe("red (exit 4)");
    expect(checkResult({ ...base, exit: 124, timedOut: true })).toBe("timed out");
    expect(checkResult({ ...base, exit: 130, aborted: true })).toBe("aborted");
  });
});

describe("heartbeat (v04 AC-78)", () => {
  function setup(): { p: Progress; dir: string; out: string[] } {
    vi.useFakeTimers();
    const dir = mkdtempSync(join(tmpdir(), "q1-beat-"));
    return { p: new Progress(dir, RUN_ID, "implement:task-1", () => new Date()), dir, out: [] };
  }

  it("Q1 AC-78: after 30 s without a line it writes still running, again every 30 s, and stops", () => {
    const { p, dir, out } = setup();
    try {
      const stop = p.heartbeat((l) => out.push(l));
      vi.advanceTimersByTime(29_000);
      expect(out).toEqual([]);
      vi.advanceTimersByTime(1_000);
      expect(out).toEqual(["   still running · 30s"]);
      vi.advanceTimersByTime(30_000);
      expect(out.at(-1)).toBe("   still running · 60s");
      stop();
      vi.advanceTimersByTime(120_000);
      expect(out.length).toBe(2);
      expect(readFileSync(join(runDir(dir, RUN_ID), "progress.log"), "utf8")).toMatch(/\timplement:task-1\tstill running · 60s\n/);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("Q1 AC-78: a progress line in between delays the heartbeat", () => {
    const { p, dir, out } = setup();
    try {
      const stop = p.heartbeat((l) => out.push(l));
      vi.advanceTimersByTime(20_000);
      p.line("   · Read a.ts");
      vi.advanceTimersByTime(20_000);
      expect(out).toEqual([]);
      vi.advanceTimersByTime(10_000);
      expect(out).toEqual(["   still running · 50s"]);
      stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
