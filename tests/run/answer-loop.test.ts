/**
 * answerLoop (src/run/blocks/gate/card.ts) through its interface: lines in from the prompter, the handler's result
 * out, and what the human is told on the way.
 */
import { describe, expect, it } from "vitest";
import { A, answerLoop } from "../../src/run/blocks/gate/card.js";
import type { Ctx } from "../../src/run/adapters/run/context.js";
import { NO_INPUT } from "../../src/run/blocks/gate/common.js";
import type { CardAnswer } from "../../src/run/core/types/types.js";
import type { StepEvent } from "../../src/run/core/rules/transitions.js";

const ANSWERS: readonly CardAnswer[] = [A.approve, A.reject];
const HINT = "Read the card again: reject needs a comment.";
const DONE: StepEvent = { type: "cancel" };

/** A Ctx with only what the loop reads: the lines the human types, the output, the kept card, a live signal. */
function fixture(lines: (string | null)[]) {
  const out: string[] = [];
  const asked: string[] = [];
  const queue = [...lines];
  const ctx = {
    answering: false,
    signal: new AbortController().signal,
    out: (l: string) => out.push(l),
    prompter: {
      ask: async (p: string) => {
        asked.push(p);
        return queue.length > 0 ? (queue.shift() ?? null) : null;
      },
    },
    run: { card: { prompts: [{ text: "?", answers: ANSWERS }], hint: HINT } },
  } as unknown as Ctx; // test double: the loop reads only these fields
  return { ctx, out, asked };
}

describe("answerLoop", () => {
  it("an answer word is taken and handed to the handler as its letter", async () => {
    const { ctx } = fixture(["approve"]);
    const seen: string[] = [];
    const r = await answerLoop(ctx, "g> ", ANSWERS, async (s) => (seen.push(s), DONE));
    expect(seen).toEqual(["a"]);
    expect(r).toBe(DONE);
  });

  it("an answer letter is taken as it is", async () => {
    const { ctx } = fixture(["  a  "]);
    const seen: string[] = [];
    await answerLoop(ctx, "g> ", ANSWERS, async (s) => (seen.push(s), DONE));
    expect(seen).toEqual(["a"]);
  });

  it("an answer that needs text and has none is asked again, and the loop shows the text the handler returns as invalid", async () => {
    const { ctx, out, asked } = fixture(["reject", "reject too slow"]);
    const seen: string[] = [];
    const HANDLER_TEXT = "Reject needs a comment after r.";
    const r = await answerLoop(ctx, "g> ", ANSWERS, async (s) => {
      seen.push(s);
      return s === "r" ? { invalid: HANDLER_TEXT } : DONE;
    });
    expect(seen).toEqual(["r", "r too slow"]);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain(HANDLER_TEXT);
    expect(out[0]).not.toContain(HINT);
    expect(out[0]).toContain("approve (a)");
    expect(asked).toEqual(["g> ", "g> "]);
    expect(r).toBe(DONE);
  });

  it("an unknown word is refused, named with the words the gate takes, and asked again", async () => {
    const { ctx, out, asked } = fixture(["bogus", "a"]);
    let calls = 0;
    const r = await answerLoop(ctx, "g> ", ANSWERS, async () => (calls++, DONE));
    expect(calls).toBe(1);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('"bogus" is not an answer at this gate');
    expect(out[0]).toContain("approve (a), reject (r)");
    expect(asked).toHaveLength(2);
    expect(r).toBe(DONE);
  });

  it("the handler result is returned", async () => {
    const { ctx, out } = fixture(["a"]);
    const r = await answerLoop(ctx, "g> ", ANSWERS, async () => DONE);
    expect(r).toBe(DONE);
    expect(out).toEqual([]);
  });

  it("'again' asks again without a message; 'invalid' prints the answers text", async () => {
    const { ctx, out } = fixture(["a", "a", "a"]);
    const results: ("again" | "invalid" | StepEvent)[] = ["again", "invalid", DONE];
    const r = await answerLoop(ctx, "g> ", () => ANSWERS, async () => results.shift() ?? DONE);
    expect(out).toEqual(["Answer approve (a) or reject (r) <comment>."]);
    expect(r).toBe(DONE);
  });

  it("no input gives the no-input event", async () => {
    const { ctx } = fixture([]);
    const r = await answerLoop(ctx, "g> ", ANSWERS, async () => DONE);
    expect(r).toBe(NO_INPUT);
  });
});
