import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { startRun, watchRun } from "../../src/run/flows/runner/index.js";
import { watchView } from "../../src/run/flows/runner/watch.js";
import { writeRun } from "../../src/run/core/run-file/store.js";
import { impl, makeFakeExecutable, quickRepo, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const DESC = "Fix the README line.";

describe("run --watch (AC-82)", () => {
  it("v04 AC-82: a finished run shows each ended step with its time; a gate's time is the human's", async () => {
    const r = quickRepo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC })).toBe(0);
    const view = watchView(r.dir, r.run().id) ?? "";
    expect(view).toMatch(/^run r-\S+ · task · finished · \d+:\d\d work · \$0\.01\n/);
    expect(view).toMatch(/ {2}✓ implement:task-1 +\d+:\d\d\n/);
    expect(view).toMatch(/ {2}✓ gate:accept +\d+:\d\d waiting for you$/);
  });

  it("v04 AC-82: the step in progress shows its time and its last 5 progress lines; a waiting gate its answer", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    const run = r.run();
    expect(watchView(r.dir, run.id)).toMatch(/⏸ waiting at gate:accept — answer: agent-stack run --resume r-/);
    // Put it back to a running implement, with more tool lines than the view shows.
    const start = new Date(Date.now() - 65_000).toISOString();
    writeRun(r.dir, { ...run, status: "running", next: "implement:task-1", steps: [{ step: "implement:task-1", start, end: null }] });
    const log = Array.from({ length: 7 }, (_, i) => `${start}\timplement:task-1\t· Read f${i}.ts`).join("\n");
    write(r.dir, `.claude/tmp/runs/${run.id}/progress.log`, `${start}\timplement:task-1\tstep implement:task-1\n${log}\n`);
    const view = watchView(r.dir, run.id) ?? "";
    expect(view).toMatch(/ {2}▶ implement:task-1 +1:0\d\n/);
    expect(view.match(/ {6}· Read f\d\.ts/g)).toEqual(["      · Read f2.ts", "      · Read f3.ts", "      · Read f4.ts", "      · Read f5.ts", "      · Read f6.ts"]);
    expect(view).not.toContain("step implement:task-1");
  });

  it("v04 AC-82: without a terminal it prints once; at a terminal it redraws until the run has ended", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC })).toBe(0);
    const id = r.run().id;
    const lines: string[] = [];
    expect(await watchRun({ projectDir: r.dir, id, isTTY: false, out: (l) => lines.push(l) })).toBe(0);
    expect(lines.join("\n")).toContain(`run ${id} · task · finished`);
    const drawn: string[] = [];
    expect(await watchRun({ projectDir: r.dir, id, isTTY: true, out: () => {}, write: (t) => drawn.push(t) })).toBe(0);
    // Enter the alternate screen once, draw one frame, leave it.
    expect(drawn.length).toBe(3);
    expect(drawn[0]).toBe("\u001b[?1049h");
    expect(drawn[1]).toMatch(/^\u001b\[H\u001b\[2J/);
    expect(drawn[2]).toBe("\u001b[?1049l");
    expect(lines.join("")).not.toContain("\u001b");
  });

  it("Q1: the alternate screen is left on Ctrl-C and on an error", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC })).toBe(0);
    const id = r.run().id;
    const run = r.run();
    writeRun(r.dir, { ...run, status: "running" });
    const ctl = new AbortController();
    const drawn: string[] = [];
    const done = watchRun({ projectDir: r.dir, id, isTTY: true, out: () => {}, signal: ctl.signal, write: (t) => drawn.push(t) });
    ctl.abort();
    expect(await done).toBe(0);
    expect(drawn[0]).toBe("\u001b[?1049h");
    expect(drawn[drawn.length - 1]).toBe("\u001b[?1049l");
    const seen: string[] = [];
    await expect(watchRun({
      projectDir: r.dir, id, isTTY: true, out: () => {},
      write: (t) => {
        seen.push(t);
        if (t.includes("\u001b[2J")) throw new Error("boom");
      },
    })).rejects.toThrow("boom");
    expect(seen[seen.length - 1]).toBe("\u001b[?1049l");
  });

  it("v04 AC-82: no run holding the lock, or a run that does not exist, is said and exits 0", async () => {
    const r = repo();
    const lines: string[] = [];
    expect(await watchRun({ projectDir: r.dir, isTTY: false, out: (l) => lines.push(l) })).toBe(0);
    expect(lines.join("\n")).toContain("No run holds the lock");
    expect(await watchRun({ projectDir: r.dir, id: "r-20990101-000000", isTTY: false, out: (l) => lines.push(l) })).toBe(0);
    expect(lines.join("\n")).toContain("does not exist");
    expect(text(r)).toBe("");
  });
});
