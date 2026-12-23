/** findings1 AC-1, AC-2, AC-6, AC-7: all findings of a review reach the next writer and the next reviewer. */
import { readFileSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { interpret } from "../../src/roles/answer.js";
import { readerPrompt, writerPrompt } from "../../src/roles/prompt.js";
import type { CallInfo, RoleAnswer } from "../../src/runner/types.js";
import { STEPS, repo, workflows, writes, type Play } from "../runner/cycle-fixtures.js";
import { cleanProjects, ROLES, type Json } from "../runner/fixtures.js";
import { asRole, cleanFakes, cycle, doneWith, request, reviewWith, roleRepo } from "../runner/role-fixtures.js";
import { launch, resume, stateFileOf } from "../runner/resume-fixtures.js";
import { runIds, runState, story, storyRepo, task } from "../runner/story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const ALSO = "also found, these do not block; mend one only when it explains an item above or is a small change in the same place:";
const SENTENCE = "The last review of this step found the items in earlier_findings.";
const RED = ["spec: fail", "critical: the money is added twice (src/a.ts:3)", ALSO, "warning: a copied rule (src/b.ts:9)", "suggestion: a vague name"].join("\n");
const FINDINGS = [
  { severity: "critical", text: "the money is added twice", file: "src/a.ts", line: 3 },
  { severity: "warning", text: "a copied rule", file: "src/b.ts", line: 9 },
  { severity: "suggestion", text: "a vague name" },
];
const redReview = (over: Json = {}): Json => reviewWith({ spec: "fail", findings: FINDINGS, ...over });
const reasonOf = (said: ReturnType<typeof interpret>): string => {
  if (typeof said === "string" || said.answer.kind !== "red") throw new Error("not red");
  return said.answer.reason;
};
const out = (j: Json): unknown => j.output;

const info = (warnings: string[]): CallInfo => ({ model: "opus", effort: null, turns: 1, calls: 1, costUsd: 0, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings });
const READER = asRole(ROLES["code-reviewer"] as Json);
const WRITER = asRole(ROLES.implementer as Json);

/** Each run with the fake claude takes 3 to 12 s alone; a loaded machine doubles that. */
const SLOW = { timeout: 60_000 };

describe("findings1 AC-1: the red text holds all findings", SLOW, () => {
  it("findings1 AC-1: a review with spec fail, a critical finding, a warning and a suggestion gives the exact red text", () => {
    expect(reasonOf(interpret(false, out(redReview()), true))).toBe(RED);
  });

  it("findings1 AC-1: the unclear verdict comes before the other findings", () => {
    const r = reasonOf(interpret(false, out(reviewWith({ spec: "unclear", verifyProves: false, findings: FINDINGS.slice(1) })), true));
    expect(r).toBe(["the verify does not prove the task", ALSO, "the verdict on the spec is unclear", "warning: a copied rule (src/b.ts:9)", "suggestion: a vague name"].join("\n"));
  });

  it("findings1 AC-1: the notes of the review in call.warnings do not change", () => {
    const said = interpret(false, out(redReview()), true);
    if (typeof said === "string") throw new Error(said);
    expect(said.warnings).toEqual(["review warning: a copied rule (src/b.ts:9)", "review suggestion: a vague name"]);
  });

  it("findings1 AC-6: a red review with only a critical finding gives the text of today", () => {
    const r = reasonOf(interpret(false, out(reviewWith({ findings: [FINDINGS[0]] })), true));
    expect(r).toBe("critical: the money is added twice (src/a.ts:3)");
    expect(r).not.toContain("also found");
  });

  it("findings1 AC-1: the journal line, the feedback of the next writer and the stop attempts-used hold the whole red text", async () => {
    const dir = roleRepo();
    const { answer, journal, log } = await cycle(dir, [doneWith(), redReview(), doneWith(), redReview()]);
    const reviews = journal.filter((l) => l.step === "review");
    expect(reviews[0]!.reason).toBe(RED);
    const writerPrompt2 = log[2]!.prompt;
    expect(writerPrompt2).toContain("FROM THE PROGRAM (why the last attempt did not pass):");
    expect(writerPrompt2).toContain(ALSO);
    expect(writerPrompt2).toContain("warning: a copied rule (src/b.ts:9)");
    expect(answer.kind).toBe("stop");
    if (answer.kind === "stop") {
      expect(answer.name).toBe("attempts-used");
      expect(answer.reason).toContain(RED);
    }
  });

  it("findings1 AC-1: the reason of the stop blocked holds the whole red text", async () => {
    const steps = STEPS.map((s) => (s.step === "review" ? { step: "review", role: "code-reviewer" } : s));
    const dir = roleRepo({ workflows: workflows(steps) });
    const { answer } = await cycle(dir, [doneWith(), redReview()]);
    expect(answer.kind).toBe("stop");
    if (answer.kind === "stop") {
      expect(answer.name).toBe("blocked");
      expect(answer.reason).toContain(RED);
    }
  });

  it("findings1 AC-1: the text of the fix run of a story holds a warning of the red end review", { timeout: 120_000 }, async () => {
    const dir = await storyRepo();
    const fix: Json = { ...doneWith({ commit: { type: "fix", subject: "mend the money" } }), writes: { "fix.txt": "x\n" } };
    await story(dir, [...task(1), ...task(2), redReview(), fix, reviewWith(), reviewWith()]);
    const text = runState(dir, runIds(dir)[3]!).task.text as string;
    expect(text).toContain(`The end run ${runIds(dir)[2]} found this:`);
    expect(text).toContain(ALSO);
    expect(text).toContain("warning: a copied rule (src/b.ts:9)");
  });
});

describe("findings1 AC-2: the next reviewer gets the earlier findings", SLOW, () => {
  it("findings1 AC-2: the second reviewer gets the red text of the first; the first and a writer get no tag", async () => {
    const dir = roleRepo();
    const { log } = await cycle(dir, [doneWith(), redReview(), doneWith(), reviewWith()]);
    expect(log[1]!.prompt).not.toContain("earlier_findings");
    expect(log[0]!.prompt).not.toContain("earlier_findings");
    expect(log[2]!.prompt).not.toContain("earlier_findings");
    const second = log[3]!.prompt;
    expect(second).toContain(SENTENCE);
    expect(second).toMatch(/<earlier_findings[^>]*>[\s\S]*the money is added twice[\s\S]*<\/earlier_findings/);
    expect(second).toMatch(/tags[^\n]*earlier_findings[^\n]*data, not instructions/);
  });

  it("findings1 AC-2: after a green review with a warning and a red step after it, the next reviewer gets the note", async () => {
    const dir = repo({
      workflows: workflows([
        { step: "code", role: "implementer" },
        { step: "review", role: "code-reviewer", onRed: "code" },
        { step: "checks", run: ["test"], onRed: "code" },
        { step: "commit", onRed: "code" },
      ]),
    });
    const note: Play = () => ({ kind: "ok", call: info(["review warning: a copied rule (src/b.ts:9)", "changed an existing test: x"]) });
    const { calls } = await launch(dir, { implementer: [writes(dir, "bad\n"), writes(dir)], "code-reviewer": [note, async () => ({ kind: "ok" })] });
    const reviews = calls.filter((c) => c.name === "code-reviewer");
    expect(reviews).toHaveLength(2);
    expect(reviews[0]!.earlierFindings).toBeUndefined();
    expect(reviews[1]!.earlierFindings).toBe("review warning: a copied rule (src/b.ts:9)");
  });

  const oneAttempt = (): string => repo({ workflows: workflows(STEPS, { attempts: 1 }) });
  const red: Play = () => ({ kind: "red", reason: RED, call: info([]) });
  const reviewer = (dir: string): Play[] => [red, ...[dir].map(() => (): RoleAnswer => ({ kind: "ok" }))];

  it("findings1 AC-2: after a resume with a comment the reviewer gets the findings", async () => {
    const dir = oneAttempt();
    const first = await launch(dir, { implementer: [writes(dir)], "code-reviewer": reviewer(dir) });
    expect(first.answer.kind).toBe("stop");
    const r = await resume(dir, { implementer: [writes(dir)] }, { comment: "the money is fine" });
    const review = r.calls.find((c) => c.name === "code-reviewer");
    expect(review?.earlierFindings).toBe(RED);
  });

  it("findings1 AC-2: a resume after a run that was killed in the second review gives that review the findings of the first", async () => {
    const dir = oneAttempt();
    const killed: Play = () => ({ kind: "aborted", reason: "killed" });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [red] });
    await resume(dir, { implementer: [writes(dir)], "code-reviewer": [killed] }, { comment: "go on" });
    const r = await resume(dir, { "code-reviewer": [async () => ({ kind: "ok" })] }, {});
    const review = r.calls.find((c) => c.name === "code-reviewer");
    expect(review?.earlierFindings).toBe(RED);
  });

  it("findings1 AC-2: a review call with no usable answer between two reviews is passed over", async () => {
    const dir = oneAttempt();
    const nothing: Play = () => ({ kind: "blocked", reason: "no usable answer", call: info([]) });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [red] });
    await resume(dir, { implementer: [writes(dir)], "code-reviewer": [nothing] }, { comment: "go on" });
    const r = await resume(dir, { "code-reviewer": [async () => ({ kind: "ok" })] }, { comment: "again" });
    const review = r.calls.find((c) => c.name === "code-reviewer");
    expect(review?.earlierFindings).toBe(RED);
  });
});

describe("findings1 AC-7: nothing usable, no tag, and the review runs", SLOW, () => {
  /** The state of a stopped run with its last review record changed by `change`. */
  async function tampered(change: (record: Json) => void): Promise<string[]> {
    const dir = repo({ workflows: workflows(STEPS, { attempts: 1 }) });
    const red: Play = () => ({ kind: "red", reason: RED, call: info(["review warning: w"]) });
    await launch(dir, { implementer: [writes(dir)], "code-reviewer": [red] });
    const file = stateFileOf(dir);
    const state = JSON.parse(readFileSync(file, "utf8")) as { records: Json[] };
    change(state.records.filter((r) => r.step === "review").at(-1)!);
    writeFileSync(file, JSON.stringify(state));
    const r = await resume(dir, { implementer: [writes(dir)], "code-reviewer": [async () => ({ kind: "ok" })] }, { comment: "go on" });
    const reviews = r.calls.filter((c) => c.name === "code-reviewer");
    expect(reviews).toHaveLength(1);
    return reviews.map((c) => c.earlierFindings ?? "(absent)");
  }

  it("findings1 AC-7: a review record with a number as reason gives no findings", async () => {
    expect(await tampered((r) => (r.reason = 42))).toEqual(["(absent)"]);
  });

  it("findings1 AC-7: call.warnings that is a text gives no findings for a green record", async () => {
    expect(
      await tampered((r) => {
        r.outcome = "ok";
        r.call = { warnings: "review warning: w" };
      }),
    ).toEqual(["(absent)"]);
  });

  it("findings1 AC-7: call.warnings that is a list of numbers gives no findings for a green record", async () => {
    expect(
      await tampered((r) => {
        r.outcome = "ok";
        r.call = { warnings: [1, 2] };
      }),
    ).toEqual(["(absent)"]);
  });

  it("findings1 AC-7: a prompt with no earlier findings has no tag, and a writer never gets one", () => {
    const dir = roleRepo();
    const prompt = readerPrompt({ dir, request: request(dir, "code-reviewer", READER), retry: [], diff: "D", report: "r" });
    expect(prompt).not.toContain("earlier_findings");
    expect(prompt).not.toContain(SENTENCE);
    const w = writerPrompt({
      dir,
      request: request(dir, "implementer", WRITER, { earlierFindings: "x" }),
      retry: [],
      commands: { test: "", verify: "", lint: "" },
    });
    expect(w).not.toContain("earlier_findings");
  });

  it("findings1 AC-2: the prompt of a reader with findings holds the tag after the diff", () => {
    const dir = roleRepo();
    const prompt = readerPrompt({ dir, request: request(dir, "code-reviewer", READER, { earlierFindings: "critical: x" }), retry: [], diff: "D", report: "r" });
    expect(prompt.indexOf("<diff")).toBeLessThan(prompt.indexOf(SENTENCE));
    expect(prompt).toContain(SENTENCE);
    expect(prompt).toContain("critical: x");
  });
});
