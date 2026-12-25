/** budget1 AC-4, AC-6, AC-11, AC-14: the part `stops by kind:` of `agent-stack stats`, with killed runs. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "budget1-stops-by-kind-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const RUNS = join(".claude", "tmp", "workflow-runs");
const T = "2026-12-03T10:00:00.000Z";

const stop = (workflow: string, name: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ type: "answer", time: T, workflow, kind: "stop", name, ...extra });
const done = (workflow: string): string => JSON.stringify({ type: "answer", time: T, workflow, kind: "done" });
const aborted = (workflow: string): string => JSON.stringify({ type: "answer", time: T, workflow, kind: "aborted" });
const start = (workflow: string): string => JSON.stringify({ type: "start", time: T, workflow });

function journal(id: string, ...l: string[]): void {
  const d = join(dir, RUNS, id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), `${l.join("\n")}\n`);
}

function lock(text: string): void {
  mkdirSync(join(dir, ".claude", "tmp", "runs"), { recursive: true });
  writeFileSync(join(dir, ".claude", "tmp", "runs", "lock"), text);
}

async function stats(): Promise<string[]> {
  const lines: string[] = [];
  await statsCommand({}, { projectDir: dir, out: (l) => lines.push(l) });
  return lines;
}

describe("stops by kind", () => {
  it("budget1 AC-4: prints errors, killed runs and rule questions of each group", async () => {
    journal("r-20261203-090000", start("task"), stop("task", "attempts-used"), done("task"));
    journal("r-20261203-100000", start("task"), stop("task", "blocked"), done("task"));
    journal("r-20261203-110000", start("task"), aborted("task"));
    journal("r-20261203-120000", start("task"), stop("task", "old-test"), done("task"));
    journal("r-20261203-130000", start("docs"), done("docs"));
    const lines = await stats();
    const at = lines.indexOf("stops by kind:");
    expect(at).toBeGreaterThan(0);
    expect(lines.slice(at + 1, at + 4)).toEqual([
      "  docs: errors 0 — · rule questions 0 —",
      "  task: errors 3 (attempts-used 1 · blocked 1 · killed 1) · rule questions 1 (old-test 1)",
      "  all: errors 3 (attempts-used 1 · blocked 1 · killed 1) · rule questions 1 (old-test 1)",
    ]);
    expect(lines[at + 1 + 3]).toMatch(/^task runs:/);
  });

  it("budget1 AC-6: a missing or bad stopKind is counted by name and is no skipped line", async () => {
    journal(
      "r-20261203-090000",
      start("task"),
      stop("task", "blocked"),
      stop("task", "norms", { stopKind: "bogus" }),
      stop("task", "old-test", { stopKind: 5 }),
      done("task"),
    );
    const lines = await stats();
    expect(lines.some((l) => l.startsWith("skipped line:"))).toBe(false);
    expect(lines).toContain("  task: errors 1 (blocked 1) · rule questions 2 (norms 1 · old-test 1)");
  });

  it("budget1 AC-11: a stop of an unknown kind is other and not an error", async () => {
    journal("r-20261203-090000", start("task"), stop("task", "zz-new"), done("task"));
    const lines = await stats();
    expect(lines).toContain("  task: errors 0 — · rule questions 0 — · other zz-new 1");
  });

  it("budget1 AC-14: a run with no answer line is killed unless it is the run of a live lock", async () => {
    const id = "r-20261203-090000";
    journal(id, start("task"));
    const killedLine = "  task: errors 1 (killed 1) · rule questions 0 —";
    const aliveLine = "  task: errors 0 — · rule questions 0 —";

    lock(JSON.stringify({ id, pid: process.pid }));
    expect(await stats()).toContain(aliveLine);

    lock(JSON.stringify({ id, pid: 2 ** 22 + 12345 }));
    expect(await stats()).toContain(killedLine);

    rmSync(join(dir, ".claude", "tmp", "runs"), { recursive: true, force: true });
    expect(await stats()).toContain(killedLine);

    lock("not json");
    expect(await stats()).toContain(killedLine);

    lock(JSON.stringify({ id: "r-20261203-235959", pid: process.pid }));
    expect(await stats()).toContain(killedLine);
  });
});
