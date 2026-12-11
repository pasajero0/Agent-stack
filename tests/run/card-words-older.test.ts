import { describe, expect, it } from "vitest";
import { card } from "../../src/run/core/run-file/run-file-records.js";
import { readAnswer } from "../../src/run/blocks/gate/card.js";

const old = (gate: string, answers: object[]) => ({
  gate,
  run: "r-1",
  stage: null,
  title: "t",
  facts: [],
  keep: [],
  prompts: [{ text: "x", default: null, answers }],
  source: null,
  hint: "h",
});

describe("words1 older card", () => {
  it("words1 AC-5: a waiting accept card with no word gets the words of the current definition", () => {
    const c = card(
      old("accept", [
        { key: "a", follows: null, label: "accept" },
        { key: "r", follows: "text", label: "reject" },
        { key: "c", follows: null, label: "cancel" },
      ]),
      "card",
    );
    const answers = c?.prompts[0]?.answers ?? [];
    expect(answers.map((a) => a.word)).toEqual(["accept", "reject", "cancel"]);
    expect(readAnswer("accept", answers)).toEqual({ line: "a" });
    expect(readAnswer("a", answers)).toEqual({ line: "a" });
  });

  it("words1 AC-5: an older spec-approve card reads r by its prompt", () => {
    const first = card(
      old("spec-approve", [
        { key: "a", follows: null, label: "approve" },
        { key: "r", follows: "text", label: "reject" },
        { key: "c", follows: null, label: "cancel" },
      ]),
      "card",
    );
    expect(first?.prompts[0]?.answers.map((a) => a.word)).toEqual(["approve", "reject", "cancel"]);
    const again = card(
      old("spec-approve", [
        { key: "a", follows: "text", label: "approve" },
        { key: "p", follows: "text", label: "replan" },
        { key: "r", follows: null, label: "restore" },
        { key: "c", follows: null, label: "cancel" },
      ]),
      "card",
    );
    expect(again?.prompts[0]?.answers.map((a) => a.word)).toEqual(["approve", "replan", "restore", "cancel"]);
  });

  it("words1 AC-5: a word kept in the card is not replaced, and an unknown letter stands for itself", () => {
    const c = card(old("limit", [{ key: "r", word: "again", follows: null, label: "x" }, { key: "z", follows: null, label: "y" }]), "card");
    expect(c?.prompts[0]?.answers.map((a) => a.word)).toEqual(["again", "z"]);
  });
});
