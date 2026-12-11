import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, quickRepo, text, type Json } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

// 0.02 min = 1.2 s of silence; the fake sleeps 6 s after its tool line, so only a stop ends it early.
const QUIET = { quietTimeoutMin: 0.02 };

/** A call that prints one finished Read line, then goes quiet. */
const quiet = (): Json => ({ ...impl({ writes: { "late.txt": "x\n" } }), tools: [{ name: "Read", closed: true }], quietAfterToolsMs: 6000 });

describe("Q1: a call that goes quiet is stopped and started again", () => {
  it("v04 AC-97: a call quiet past the limit is killed and started again with the same prompt, and the stop is written down", async () => {
    const r = quickRepo({ run: QUIET });
    r.script([quiet(), impl({ writes: { "notes.txt": "n\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(r.logged().length).toBe(3);
    expect(r.logged()[2]?.prompt).toBe(r.logged()[1]?.prompt);
    expect(run.calls).toBe(3);
    expect(run.tasks[0]?.attempts).toBe(1); // no attempt counted for the stop
    expect(run.quietStops).toHaveLength(1);
    expect(run.quietStops?.[0]).toMatchObject({ role: "implement", task: "task-1" });
    expect(run.quietStops?.[0]?.seconds).toBeGreaterThanOrEqual(1);
    expect(run.quietStops?.[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(text(r)).toMatch(/quiet: the implement call printed nothing for \d+s; starting it again/);
    expect(text(r)).toMatch(/ {3}quiet in \d+s/);
  });

  it("v04 AC-98: when the call started again also goes quiet, it ends as a timeout and the attempt fails", async () => {
    const r = quickRepo({ run: QUIET });
    r.script([quiet(), quiet(), impl({ model: "opus", writes: { "notes.txt": "n\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(run.quietStops).toHaveLength(2);
    expect(run.calls).toBe(4);
    expect(text(r)).toMatch(/printed nothing for \d+s; ending it as a timeout/);
    expect(r.logged()[3]?.prompt).toContain("of silence"); // the failed attempt's reason reaches the next attempt
  });

  it("v04 AC-99: a call with an open Bash tool that prints nothing for longer than the limit is not stopped", async () => {
    const r = quickRepo({ run: QUIET });
    r.script([{ ...impl({ writes: { "notes.txt": "n\n" } }), tools: [{ name: "Bash", input: { command: "pnpm test" } }], quietAfterToolsMs: 2500 }]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(run.quietStops).toBeUndefined();
    expect(run.calls).toBe(2);
    expect(text(r)).not.toContain("quiet:");
  });
});
