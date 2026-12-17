/** Reading the marks must never lose the answer: a throw becomes a warning (fix round). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { GATES, workflows, play, repo } from "../runner/cycle-fixtures.js";
import { cleanProjects, copy, ROLES } from "../runner/fixtures.js";
import { put } from "../runner/cycle-fixtures.js";

vi.mock("../../src/run/adapters/env/deprecated.js", async (original) => ({
  ...(await original<typeof import("../../src/run/adapters/env/deprecated.js")>()),
  markedFiles: () => {
    throw new Error("boom");
  },
}));

afterEach(cleanProjects);

describe("the marks cannot be read", () => {
  it("the answer stays, with a warning", async () => {
    const dir = repo({ gates: copy(GATES), workflows: workflows([{ step: "code", role: "implementer" }, { step: "commit" }], { attempts: 1 }) });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ implementer: { ...ROLES.implementer, writes: ["code"] }, "code-reviewer": ROLES["code-reviewer"] }));
    const { answer } = await play(dir, { implementer: [() => (put(dir, "work.txt", "good\n"), { kind: "ok", commit: { type: "feat", subject: "w" } })] });
    expect(answer.kind).toBe("done");
    const w = answer.kind === "done" ? answer.warnings.join("\n") : "";
    expect(w).toContain("marks");
    expect(w).toContain("boom");
  });
});
