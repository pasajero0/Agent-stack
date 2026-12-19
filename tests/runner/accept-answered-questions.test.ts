/** Brief 24, item 4, the accept card: a question that an answer of a human closed is one line with a number, never its text. */
import { afterEach, describe, expect, it } from "vitest";
import { prepareAccept } from "../../src/runner/accept.js";
import { repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { launch, resume, RID } from "./resume-fixtures.js";

afterEach(cleanProjects);

const CALL = { model: "opus", effort: null, turns: 1, calls: 1, costUsd: null, tools: {}, skillCalls: 0, denials: null, tokens: null, warnings: ["review suggestion: the name is vague"] };
const asks: Play = () => ({ kind: "blocked", reason: "no key", questions: ["which key?"] });
const card = (dir: string): string => {
  const p = prepareAccept(dir, RID, {});
  if (p.kind !== "ready") throw new Error(p.lines.join("; "));
  return p.lines.join("\n");
};

describe("item 4: the accept card after an answer", () => {
  it("stop with a question, resume --comment, done: no text of the question, one line with the number and the journal", async () => {
    const dir = repo();
    expect((await launch(dir, { implementer: [asks] })).answer.kind).toBe("stop");
    expect((await resume(dir, { implementer: [writes(dir)] }, { comment: "use the blue key" })).code).toBe(0);
    const text = card(dir);
    expect(text).not.toContain("which key?");
    expect(text).toContain(`1 question came before the last answer of a human; see .claude/tmp/workflow-runs/${RID}/journal.jsonl`);
  });

  it("the review notes before the answer are counted in the same line, with the questions", async () => {
    const dir = repo();
    const both: Play = () => ({ kind: "blocked", reason: "no key", questions: ["which key?"], call: CALL });
    await launch(dir, { implementer: [both] });
    expect((await resume(dir, { implementer: [writes(dir)] }, { comment: "use the blue key" })).code).toBe(0);
    const text = card(dir);
    expect(text).not.toContain("the name is vague");
    expect(text).toContain(`1 question and 1 review note came before the last answer of a human; see .claude/tmp/workflow-runs/${RID}/journal.jsonl`);
  });

  it("a plain resume after a stop with a question loses nothing: the line is there", async () => {
    const dir = repo();
    await launch(dir, { implementer: [asks] });
    expect((await resume(dir, { implementer: [writes(dir)] })).code).toBe(0);
    const text = card(dir);
    expect(text).toContain("question for a human: which key?");
    expect(text).not.toContain("answer of a human");
  });

  it("a question that was asked and not answered is shown in full, with no line of a number", async () => {
    const dir = repo();
    const ask = writes(dir, "good\n", { kind: "ok", questions: ["which key?"], commit: { type: "feat", subject: "add the work" } });
    expect((await launch(dir, { implementer: [ask] })).answer.kind).toBe("done");
    const text = card(dir);
    expect(text).toContain("question for a human: which key?");
    expect(text).not.toContain("asked before the last answer");
  });
});
