import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun } from "../../src/run/flows/runner/index.js";
import { runDir } from "../../src/run/core/run-file/store.js";
import { impl, makeFakeExecutable, repo, text } from "./engine-fixture.js";
import { plan, toPlanApprove } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

describe("Q1: an answer handler that throws", () => {
  it("Q1: the d answer fails on a git step; the run waits at the same gate and the next answer is accepted", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), impl({ status: "BLOCKED", report: "the key is missing" })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", status: "waiting" });
    const before = r.run();

    // A folder where the temporary index file belongs: the defer step throws a plain Error, not a RunError.
    const index = join(runDir(r.dir, before.id), "defer.index");
    mkdirSync(index);
    let threw = false;
    try {
      await resumeRun({ ...r.opts(), answers: ["d too hard"] });
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);

    const after = r.run();
    expect(after.status).toBe("waiting");
    expect(after.next).toBe("gate:limit");
    expect(after.gates).toEqual(before.gates);
    expect(after.tasks).toEqual(before.tasks);

    rmSync(index, { recursive: true, force: true });
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["c"] }), text(r)).toBe(0);
    expect(text(r)).not.toContain("--answer needs a run waiting");
    expect(r.run().status).toBe("cancelled");
  });
});
