import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { clarify, scout, TASK_DESC } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const MINOR = [
  { text: "Keep the run id in the log line?", recommended: "yes, keep it" },
  { text: "Sort the list by name?", recommended: "yes, by name" },
  { text: "Print a line for every skipped file?", recommended: "yes, one line each" },
];

const LINE = "Minor answers: Enter keeps every recommendation; m<n> and your answer on one line changes one.";

async function waiting(o: Parameters<typeof clarify>[0] = {}): Promise<Repo> {
  const r = repo();
  r.script([scout(), clarify({ minor: MINOR, ...o })]);
  expect(await startRun({ ...r.opts(), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  return r;
}

const SPEC = { expectRole: "spec", output: { needsHumanDecision: [] } };

describe("grill1 minor input", () => {
  it("grill1 AC-5: the worked case gives the Contract's run.answers, and the line is printed once", async () => {
    const r = await waiting();
    r.script([scout(), clarify({ minor: MINOR }), SPEC]);
    await resumeRun({ ...r.opts(), answers: ["", "m3 no", "m3 only for errors", "", "", ""] });
    expect(r.run().answers).toEqual([
      { question: "Which file?", answer: "hello.txt" },
      { question: MINOR[0]?.text, answer: "yes, keep it", group: "minor" },
      { question: MINOR[1]?.text, answer: "yes, by name", group: "minor" },
      { question: MINOR[2]?.text, answer: "only for errors", group: "minor", changed: true },
    ]);
    expect(r.run().stage).not.toBeNull();
    expect(text(r).split(LINE).length - 1).toBe(1);
  });

  it("grill1 AC-13: a bad minor line under --answer exits 1, applies nothing and keeps waiting", async () => {
    for (const bad of ["m2", "m4 x", "hello"]) {
      const r = await waiting();
      expect(await resumeRun({ ...r.opts(), answers: ["", bad] })).toBe(1);
      expect(r.run().next).toBe("gate:answers");
      expect(r.run().answers ?? []).toEqual([]);
    }
    const r = await waiting();
    await resumeRun({ ...r.opts(), answers: ["", "m2"] });
    expect(text(r)).toContain("m2 needs an answer after the number.");
    const r2 = await waiting();
    await resumeRun({ ...r2.opts(), answers: ["", "m4 x"] });
    expect(text(r2)).toContain("There is no minor question m4; type m1 to m3, or Enter to keep the rest.");
    const r3 = await waiting();
    await resumeRun({ ...r3.opts(), answers: ["", "hello"] });
    expect(text(r3)).toContain("Type m<n> and your answer, Enter to keep the rest, or c to cancel.");
  }, 60_000);

  it("grill1 AC-14: c cancels at the minor prompt; running out of lines exits 3 and applies nothing", async () => {
    const r = await waiting();
    await resumeRun({ ...r.opts(), answers: ["", "c"] });
    expect(r.run().gates.at(-1)?.decision).toBe("cancel");
    const r2 = await waiting();
    expect(await resumeRun({ ...r2.opts(), answers: ["", "m1 x"] }), text(r2)).toBe(3);
    expect(r2.run().next).toBe("gate:answers");
    expect(r2.run().answers ?? []).toEqual([]);
  });

  it("grill1 AC-18: a later line for the same id wins", async () => {
    const r = await waiting();
    r.script([scout(), clarify({ minor: MINOR }), SPEC]);
    await resumeRun({ ...r.opts(), answers: ["", "m1 a", "m1 b", "", "", ""] });
    expect(r.run().answers?.[1]).toEqual({ question: MINOR[0]?.text, answer: "b", group: "minor", changed: true });
  });

  it("grill1 AC-19: a line equal to the recommendation is still changed", async () => {
    const r = await waiting();
    r.script([scout(), clarify({ minor: MINOR }), SPEC]);
    await resumeRun({ ...r.opts(), answers: ["", "m2 yes, by name", "", "", ""] });
    expect(r.run().answers?.[2]).toEqual({ question: MINOR[1]?.text, answer: "yes, by name", group: "minor", changed: true });
  });

  it("words1 AC-4: the size words task, story, epic are taken in any case", async () => {
    const r = await waiting({ size: "story", split: [{ id: "C1", goal: "part one" }] });
    expect(await resumeRun({ ...r.opts(), answers: ["", "m1 no", "", "EPIC"] }), text(r)).toBe(0);
    expect(r.run().size).toBe("epic");
  });

  it("grill1 AC-21: with epic the minor prompt is read before the size and stored", async () => {
    const r = await waiting({ size: "epic", split: [{ id: "C1", goal: "part one" }] });
    expect(await resumeRun({ ...r.opts(), answers: ["", "m1 no", "", "epic"] }), text(r)).toBe(0);
    expect(r.run().answers?.[1]).toEqual({ question: MINOR[0]?.text, answer: "no", group: "minor", changed: true });
    expect(r.run().answers).toHaveLength(4);
  });
});
