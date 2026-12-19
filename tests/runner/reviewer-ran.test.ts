/** Brief 23b item H: the reviewer is told which commands ran since the last step that writes code; a docs writer does not reset them. */
import { afterEach, describe, expect, it } from "vitest";
import { put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, ROLES } from "./fixtures.js";
import { launch } from "./resume-fixtures.js";

afterEach(cleanProjects);

describe("item H: commands since the writer of code", () => {
  it("code, checks, docs, review: the reviewer sees the commands of the checks", async () => {
    const steps = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"], onRed: "code" }, { step: "docs", role: "scribe" }, { step: "review", role: "code-reviewer" }, { step: "commit" }];
    const dir = repo({ workflows: { task: { attempts: 2, steps } } });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ ...ROLES, scribe: { agent: "claude-code", model: "sonnet", writes: ["docs"] } }));
    const writeDoc: Play = () => (put(dir, "docs/notes.md", "notes\n"), { kind: "ok" });
    const { answer, calls } = await launch(dir, { implementer: [writes(dir)], scribe: [writeDoc] });
    expect(answer.kind).toBe("done");
    const review = calls.find((c) => c.name === "code-reviewer");
    expect(review?.ran.map((c) => c.name)).toEqual(["test", "task-verify"]);
  });
});
