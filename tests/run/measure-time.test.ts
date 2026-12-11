/**
 * F1: the time gate:measure spends running its measurements is work: its own `measure` entry in the run's step
 * times. The time the gate then waits for an answer stays waiting, in the gate:measure entry.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { timeFacts } from "../../src/run/adapters/env/timing.js";
import { times } from "../../src/run/core/rules/time.js";
import { DESC, impl, makeFakeExecutable, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const sec = (s: { start: string; end: string | null }): number =>
  s.end === null ? -1 : (Date.parse(s.end) - Date.parse(s.start)) / 1000;

describe("F1: gate:measure measurement time", () => {
  it("F1: a run whose gate:measure ran measurements records a measure entry as work; the card wait stays waiting", async () => {
    const r = repo({ run: { allowedCommands: ["true", "test", "grep", ".claude/bin/health"] } });
    // health takes one second, then is red, so gate:measure stops with its card.
    write(r.dir, ".claude/bin/health", '#!/usr/bin/env bash\nsleep 1\necho "  over limit: big.txt now 500 limit 400 broken"\nexit 1\n');
    chmodSync(join(r.dir, ".claude/bin/health"), 0o755);
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: health stub");
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);

    let run = r.run();
    expect(run.next).toBe("gate:measure");
    const names = run.steps.map((s) => s.step);
    expect(names.slice(-3)).toEqual(["commit:task-1", "measure", "gate:measure"]);
    const measure = run.steps.at(-2);
    const gate = run.steps.at(-1);
    if (measure === undefined || gate === undefined) throw new Error("no steps");
    // The measurements ran in the measure entry; the gate entry waits for the answer, still open.
    expect(sec(measure)).toBeGreaterThanOrEqual(1);
    expect(gate.end).toBeNull();
    expect(Date.parse(gate.start)).toBeGreaterThanOrEqual(Date.parse(measure.end ?? ""));
    const later = new Date(Date.parse(gate.start) + 60_000);
    expect(times(run, later).waitSec).toBe(60);
    expect(timeFacts(run, later).find((l) => l.startsWith("by step:"))).toMatch(/measure \d+:\d\d/);

    // The answer keeps the measure entry as it was and ends the gate entry.
    expect(await resumeRun({ ...r.opts({ gate: ["c"] }) }), text(r)).toBe(0);
    run = r.run();
    expect(run.steps.filter((s) => s.step === "measure")).toEqual([measure]);
    expect(run.steps.filter((s) => s.step === "gate:measure").every((s) => s.end !== null)).toBe(true);
  });
});
