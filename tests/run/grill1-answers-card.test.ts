import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { patchRun, clarify, scout, TASK_DESC } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const MINOR = [
  { text: "Trailing newline?", recommended: "yes" },
  { text: "File mode?", recommended: "0644" },
];

/** Starts a run that waits at gate:answers (no gate input, exit 3). */
async function toAnswers(r: Repo, c: ReturnType<typeof clarify>): Promise<void> {
  r.script([scout(), c]);
  expect(await startRun({ ...r.opts(), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
}

describe("grill1 answers card", () => {
  it("grill1 AC-4: minor facts follow the main facts, the minor prompt sits before the size, bigger is a fact", async () => {
    const r = repo();
    await toAnswers(r, clarify({ minor: MINOR, bigger: "likely two stages" }));
    const card = r.run().card;
    const facts = card?.facts ?? [];
    const q = facts.indexOf("Q1: Which file? [recommended: hello.txt]");
    expect(q).toBeGreaterThan(-1);
    expect(facts[q + 1]).toBe("m1: Trailing newline? [recommended: yes]");
    expect(facts[q + 2]).toBe("m2: File mode? [recommended: 0644]");
    expect(facts[q + 3]).toBe("bigger than stated: likely two stages");
    expect(card?.prompts.map((p) => p.text)).toEqual([
      "Which file?",
      "minor answers: m<n> and your answer on one line changes one, repeat for more; Enter keeps the other recommendations",
      "size",
      "stage id (read only for task or story)",
    ]);
    expect(card?.prompts[1]).toEqual({
      text: "minor answers: m<n> and your answer on one line changes one, repeat for more; Enter keeps the other recommendations",
      default: "",
      answers: [
        { key: "m1", word: "m1", follows: "text", label: "change minor answer 1 (same line)" },
        { key: "m2", word: "m2", follows: "text", label: "change minor answer 2 (same line)" },
        { key: "c", word: "cancel", follows: null, label: "cancel" },
      ],
    });
  });

  it("grill1 AC-9: a stored proposal without minor gives the card of today", async () => {
    const r = repo();
    await toAnswers(r, clarify());
    const run = r.run();
    const { minor: _m, ...old } = run.proposal as Record<string, unknown>;
    patchRun(r, { proposal: old as typeof run.proposal, card: null });
    const lines: string[] = [];
    const { resumeRun } = await import("../../src/run/flows/runner/index.js");
    expect(await resumeRun({ ...r.opts(), out: (l: string) => lines.push(l) })).toBe(3);
    const card = r.run().card;
    expect(card?.facts.some((f) => /^m\d+:/.test(f))).toBe(false);
    expect(card?.prompts.map((p) => p.text)).toEqual(["Which file?", "size", "stage id (read only for task or story)"]);
  });

  it("grill1 AC-16: with 0 main questions the first prompt is the minor prompt and the waiting line lists its keys", async () => {
    const r = repo();
    await toAnswers(r, clarify({ questions: [], minor: MINOR }));
    const card = r.run().card;
    expect(card?.prompts[0]?.answers.map((a) => a.key)).toEqual(["m1", "m2", "c"]);
    expect(card?.prompts.map((p) => p.text)[1]).toBe("size");
    expect(text(r)).toContain("for your answer (m1 <text> | m2 <text> | cancel (c))");
  });

  it("grill1 AC-17: no minor and no bigger gives the card and prompts of today", async () => {
    const r = repo();
    await toAnswers(r, clarify());
    const card = r.run().card;
    expect(card?.facts.some((f) => /^m\d+:|^bigger than stated/.test(f))).toBe(false);
    expect(card?.prompts.map((p) => p.text)).toEqual(["Which file?", "size", "stage id (read only for task or story)"]);
  });

  it("grill1 AC-22: a bigger note without minor questions shows the fact and no minor prompt", async () => {
    const r = repo();
    await toAnswers(r, clarify({ bigger: "likely two stages" }));
    const card = r.run().card;
    expect(card?.facts).toContain("bigger than stated: likely two stages");
    expect(card?.prompts.map((p) => p.text)).toEqual(["Which file?", "size", "stage id (read only for task or story)"]);
  });
});
