/**
 * Defect 155 at the place it lived, the driver (`drive.ts`): the hold of the step is spawned first, the leftover hold of
 * another idle run is killed only after AWAKE_OVERLAP_MS, and the new hold is never killed by the sweep. Fake spawner,
 * fake killer, fake timers (setTimeout and clearTimeout only, so the run itself still goes on).
 */
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { AWAKE_OVERLAP_MS } from "../../src/run/core/config/lists.js";
import { runDir, writeRun } from "../../src/run/core/run-file/store.js";
import type { RunFile } from "../../src/run/core/types/types.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => {
  vi.useRealTimers();
  cleanupProjects();
});

const OTHER = "r-20250101-000000";
const LEFTOVER_PID = 4242;

describe("defect 155: the driver starts the hold before it stops leftover holds", () => {
  it("D155 AC-8: the step hold is spawned first; the leftover is killed only after AWAKE_OVERLAP_MS; the new hold is not killed", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    // A leftover hold of another run of the project that is not live.
    mkdirSync(runDir(r.dir, OTHER), { recursive: true });
    const other: RunFile = {
      id: OTHER, description: "d", mode: "task", specFlow: "merge", specApproved: null, status: "cancelled", next: "implement:T1", returnTo: null,
      limitReason: null, proposal: null, stage: null, stagePrefill: null, size: null, branch: "main", baseCommit: null, tasks: [],
      createdBranches: [], gates: [], answers: [], humanDecisions: [], costUsd: 0, costUnknownCalls: 0, card: null, steps: [],
      estimateSec: null, calls: 0, fuse: { calls: 40 },
    };
    writeRun(r.dir, other);
    writeFileSync(join(runDir(r.dir, OTHER), "awake.pid"), `${LEFTOVER_PID}\n`);

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const events: string[] = [];
    let pid = 700;
    const awakeIo = {
      spawner: (cmd: string, args: string[]) => {
        const child = Object.assign(new EventEmitter(), { pid: ++pid, unref: () => undefined });
        events.push(`spawn ${child.pid} ${cmd} ${args.join(" ")}`);
        return child as unknown as ChildProcess;
      },
      kill: (p: number) => {
        events.push(`kill ${p}`);
        return true;
      },
      platform: "darwin" as const,
      enabled: true,
    };
    const base = r.opts();
    let before: string[] | null = null;
    let after: string[] | null = null;
    const out = (line: string): void => {
      base.out?.(line);
      if (before !== null) return;
      // The first line the run prints comes after the step hold started and before the overlap is over.
      before = [...events];
      vi.advanceTimersByTime(AWAKE_OVERLAP_MS - 1);
      expect(events).toEqual(before);
      vi.advanceTimersByTime(1);
      after = [...events];
    };
    await startRun({ ...base, out, mode: "task", description: DESC, awakeIo });

    expect(before).not.toBeNull();
    expect(before![0]).toMatch(/^spawn 701 caffeinate/);
    expect(before!.some((e) => e.startsWith("kill"))).toBe(false);
    expect(after).toEqual([before![0], `kill ${LEFTOVER_PID}`]);
    // `after` holds exactly the spawn and the leftover kill: the sweep did not kill the new hold (pid 701).
  });
});
