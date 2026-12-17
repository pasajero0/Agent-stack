/** The look for an unchecked run must never lose the answer: a throw becomes a warning. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { pipelines, play, repo, writes } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";

// Only the call that comes from unchecked.ts throws; the rest of the run needs the real git.
vi.mock("../../src/run/adapters/git/git.js", async (original) => {
  const real = await original<typeof import("../../src/run/adapters/git/git.js")>();
  return {
    ...real,
    taskDiffPaths: (...args: Parameters<typeof real.taskDiffPaths>) => {
      if (new Error().stack?.includes("guards/unchecked.ts") === true) throw new Error("boom");
      return real.taskDiffPaths(...args);
    },
  };
});

afterEach(cleanProjects);

describe("the look for an unchecked run fails", () => {
  it("the answer stays done, with no guarantees and the reason", async () => {
    const dir = repo({ pipelines: pipelines([{ step: "code", role: "implementer" }, { step: "checks", run: ["test"] }, { step: "commit" }]) });
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind !== "done") throw new Error(`not done: ${answer.kind}`);
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings).toContain("could not tell whether a check saw the code (boom): this run has no guarantees");
  });
});
