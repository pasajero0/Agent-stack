/** Brief 23a, item 5: after a change of code by hand the checks run again, also when a step that writes only docs stands after them. */
import { afterEach, describe, expect, it } from "vitest";
import { put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, ROLES } from "./fixtures.js";
import { launch, resume } from "./resume-fixtures.js";

afterEach(cleanProjects);

const STEPS = [
  { step: "code", role: "implementer" },
  { step: "checks", run: ["test", "task-verify"], onRed: "code" },
  { step: "docs", role: "scribe" },
  { step: "review", role: "code-reviewer", onRed: "code" },
  { step: "commit" },
];

const blocked: Play = () => ({ kind: "blocked", reason: "look again", questions: [] });

describe("item 5: code that a human changed is seen by the checks", () => {
  it("code, checks, docs, review: a stop at the review and a hand change send the run back to the checks", async () => {
    const dir = repo({ workflows: { task: { attempts: 2, steps: STEPS } } });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ ...ROLES, scribe: { agent: "claude-code", model: "sonnet", writes: ["docs"] } }));
    const writeDoc: Play = () => (put(dir, "docs/notes.md", "notes\n"), { kind: "ok" });
    const first = await launch(dir, { implementer: [writes(dir)], scribe: [writeDoc], "code-reviewer": [blocked] });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("blocked");
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, {});
    expect(r.code).toBe(0);
    expect(r.text).toContain("step checks#1");
    expect(r.calls.map((c) => c.name)).toEqual(["scribe", "code-reviewer"]);
  });
});

describe("brief 23b item C: a workflow with no step that writes code", () => {
  async function docsRun(steps: object[]): Promise<string> {
    const dir = repo({ workflows: { task: { attempts: 2, steps } } });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ ...ROLES, scribe: { agent: "claude-code", model: "sonnet", writes: ["docs"] } }));
    const writeDoc: Play = () => (put(dir, "docs/notes.md", "notes\n"), { kind: "ok" });
    const first = await launch(dir, { scribe: [writeDoc], "code-reviewer": [blocked] }, { task: { verify: "" } });
    expect(first.answer.kind === "stop" && first.answer.name).toBe("blocked");
    put(dir, "by-hand.js", "export const x = 1;\n");
    return dir;
  }

  it("a hand change and no run step before the stop: the run goes on at the step that stopped, the writer is not called again", async () => {
    const dir = await docsRun([{ step: "write", role: "scribe" }, { step: "review", role: "code-reviewer" }, { step: "commit" }]);
    const r = await resume(dir, {});
    expect(r.calls.map((c) => c.name)).toEqual(["code-reviewer"]);
  });

  it("a run step before the stop: the run goes on at the first one", async () => {
    const dir = await docsRun([{ step: "write", role: "scribe" }, { step: "checks", run: ["lint"] }, { step: "review", role: "code-reviewer" }, { step: "commit" }]);
    const r = await resume(dir, {});
    expect(r.calls.map((c) => c.name)).toEqual(["code-reviewer"]);
    expect(r.text).toContain("step checks#");
  });
});

describe("brief 23b item G: an answer with a comment and a hand change of code", () => {
  it("the nearest writer is a docs writer: the run goes back to the writer of code, so that the checks run again", async () => {
    const steps = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"], onRed: "code" }, { step: "docs", role: "scribe" }, { step: "review", role: "code-reviewer" }, { step: "commit" }];
    const dir = repo({ workflows: { task: { attempts: 3, steps } } });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ ...ROLES, scribe: { agent: "claude-code", model: "sonnet", writes: ["docs"] } }));
    const writeDoc: Play = () => (put(dir, "docs/notes.md", "notes\n"), { kind: "ok" });
    await launch(dir, { implementer: [writes(dir)], scribe: [writeDoc], "code-reviewer": [blocked] });
    put(dir, "by-hand.js", "export const x = 1;\n");
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "look at by-hand.js" });
    expect(r.calls.map((c) => c.name)[0]).toBe("implementer");
    expect(r.text).toContain("step checks#");
  });
});
