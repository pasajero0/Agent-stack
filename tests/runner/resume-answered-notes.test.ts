/** Brief 24, item 4: an answered stop leaves no open question; the journal keeps what it said. */
import { afterEach, describe, expect, it } from "vitest";
import { repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { journalLines, launch, resume } from "./resume-fixtures.js";
import { forge } from "./resume-more-fixtures.js";

afterEach(cleanProjects);

const blocked: Play = () => ({ kind: "blocked", reason: "no key", questions: [] });
const QUESTION = "question for a human: which key?";
const REVIEW = "review suggestion: the name is vague";
const UNCLEAR = "review: the verdict on the spec is unclear";
const KEPT = ["changed an existing test: a.test.js (the old one was wrong)", "norm accepted by a human: maxFileLines src/big.ts is 600 (accepted at 640 on x, run r-1): cut later"];

/** A stopped run whose state holds the notes of the attempts before the answer. */
async function stoppedWithNotes(): Promise<string> {
  const dir = repo();
  expect((await launch(dir, { implementer: [blocked] })).answer.kind).toBe("stop");
  forge(dir, { warnings: [QUESTION, REVIEW, UNCLEAR, ...KEPT] });
  return dir;
}

const lastAnswer = (dir: string): Json => journalLines(dir).filter((l) => l.type === "answer").at(-1)!;

describe("item 4: an answered stop leaves no open question", () => {
  it("after --comment the question notes and the review notes are gone from the answer, every other warning stays", async () => {
    const dir = await stoppedWithNotes();
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "use the blue key" });
    expect(r.code).toBe(0);
    const warnings = lastAnswer(dir).warnings as string[];
    expect(warnings).not.toContain(QUESTION);
    expect(warnings).not.toContain(REVIEW);
    expect(warnings).not.toContain(UNCLEAR);
    for (const kept of KEPT) expect(warnings).toContain(kept);
  });

  it("a question that a later step asks again is shown", async () => {
    const dir = await stoppedWithNotes();
    const again = writes(dir, "good\n", { kind: "ok", questions: ["which key?"], commit: { type: "feat", subject: "add the work" } });
    await resume(dir, { implementer: [again] }, { comment: "use the blue key" });
    expect(lastAnswer(dir).warnings).toContain(QUESTION);
  });

  it("a resume with no comment changes nothing here", async () => {
    const dir = await stoppedWithNotes();
    await resume(dir, { implementer: [writes(dir)] });
    const warnings = lastAnswer(dir).warnings as string[];
    expect(warnings).toContain(QUESTION);
    expect(warnings).toContain(REVIEW);
  });

  it("the journal lines written before the answer are not changed", async () => {
    const dir = await stoppedWithNotes();
    const before = journalLines(dir);
    await resume(dir, { implementer: [writes(dir)] }, { comment: "use the blue key" });
    expect(journalLines(dir).slice(0, before.length)).toEqual(before);
  });
});
