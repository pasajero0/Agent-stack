/**
 * One end of a run: a cancel at gate:cleanup-off ends like every other end (the end step runs once, the step closes).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { startRun } from "../../src/run/flows/runner/index.js";
import type { ProcessIo } from "../../src/run/adapters/process/leftovers.js";
import { cleanupProjects } from "../hooks/fixture.js";
import { DESC, makeFakeExecutable, repo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(cleanupProjects);

const failingPs = (): ProcessIo => ({ read: () => [], readAsync: async () => [], kill: vi.fn(), markCheck: () => "ps failed" });

describe("end1: endRun", () => {

  it("end1 AC-1: a cancel at gate:cleanup-off runs atEnd once, after the run is saved as cancelled", async () => {
    const r = repo();
    const seen: string[] = [];
    const atEnd = vi.fn(async (dir: string, id: string) => {
      seen.push(JSON.parse(readFileSync(join(dir, ".claude/tmp/runs", id, "run.json"), "utf8")).status);
    });
    const code = await startRun({ ...r.opts({ gate: ["c"] }), processes: failingPs(), mode: "task", description: DESC, atEnd });
    expect(code, text(r)).toBe(0);
    expect(atEnd).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(["cancelled"]);
  });

  it("end1 AC-2: that cancel leaves no open step in the run file", async () => {
    const r = repo();
    await startRun({ ...r.opts({ gate: ["c"] }), processes: failingPs(), mode: "task", description: DESC });
    const run = JSON.parse(readFileSync(join(r.dir, ".claude/tmp/runs", r.run().id, "run.json"), "utf8")) as { steps: { end: string | null }[] };
    expect(run.steps.filter((s) => s.end === null)).toEqual([]);
  });
});
