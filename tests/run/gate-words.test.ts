/**
 * Gate words: every card answer has a full word; one parser takes the word (any case) or the letter, and a word with
 * text follows the rule of its letter. The card and the waiting line name the word first, then the letter.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { cardText, readAnswer, A } from "../../src/run/blocks/gate/card.js";
import { limitAnswers } from "../../src/run/flows/gates/limit-card.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import type { ProcessIo } from "../../src/run/adapters/process/leftovers.js";
import type { CardAnswer } from "../../src/run/core/types/types.js";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { clarify, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, toPlanApprove } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const routing = { retry: "sonnet·low" } as Parameters<typeof limitAnswers>[1];
const scope = { mode: "story" as const, task: "T1", titles: true };
type Rec = { gate: string; decision: string; comment: string | null; reason?: string };

/** The records of `gate` in run.json, the fields the answer decides; the time and the answer source left out. */
const records = (r: Repo, gate: string): Rec[] =>
  r
    .run()
    .gates.filter((g) => g.gate === gate)
    .map((g) => ({ gate: g.gate, decision: g.decision, comment: g.comment, ...(g.reason !== undefined ? { reason: g.reason } : {}) }));

/** Runs the same gate twice, once with the letters and once with the words: same exit code, same records. */
async function sameRecords(gate: string, letters: string[], words: string[], at: (answers: string[]) => Promise<{ r: Repo; code: number }>): Promise<Rec[]> {
  const byLetter = await at(letters);
  const byWord = await at(words);
  expect(byWord.code, text(byWord.r)).toBe(byLetter.code);
  expect(records(byLetter.r, gate).length).toBeGreaterThan(0);
  expect(records(byWord.r, gate)).toEqual(records(byLetter.r, gate));
  return records(byLetter.r, gate);
}

/** Spec flow branch on its own work branch; the run waits at gate:spec-approve (the first approval). */
async function toFirstApproval(): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", "release/1.0");
  r.script([scout(), clarify(), spec(), plan()]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:spec-approve");
  return r;
}

/** A task-run repo whose health is red until README.md says "second" (as in engine-measure-answers). */
function redRepo(): Repo {
  const test = "bash .git/test.sh";
  const r = repo({ test, run: { allowedCommands: ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", test] } });
  write(r.dir, ".git/test.sh", "#!/usr/bin/env bash\nexit 0\n");
  const health = `#!/usr/bin/env bash\ngrep -q second README.md && exit 0\necho "  over limit: big.txt base new now 500 limit 400 broken"\nexit 1\n`;
  for (const [name, body] of [["health", health], ["trace", "#!/usr/bin/env bash\nexit 0\n"]] as const) {
    write(r.dir, `.claude/bin/${name}`, body);
    chmodSync(join(r.dir, `.claude/bin/${name}`), 0o755);
  }
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "chore: measurement stubs");
  return r;
}

/** A fake ps that fails, so the run stops at gate:cleanup-off first; null is a ps that works again. */
const failingPs = (reason: string | null = "ps failed"): ProcessIo => ({ read: () => [], readAsync: async () => [], kill: vi.fn(), markCheck: () => reason });

const REASONS = ["fuse", "decision", "tests-changed", "test-conflict", "refused-command", "network", "load", "attempts", "blocked", "review-loop", "other"];

describe("gate words: the shared parser", () => {
  it("gate-words: every answer of every limit card has a lower-case word, one per key", () => {
    for (const reason of REASONS) {
      const answers = limitAnswers(reason, routing, scope);
      for (const a of answers) expect(a.word, `${reason} ${a.key}`).toMatch(/^[a-z][a-z-]+$/);
      expect(new Set(answers.map((a) => a.word)).size).toBe(answers.length);
      expect(new Set(answers.map((a) => a.key)).size).toBe(answers.length);
    }
  });

  it("gate-words: for each limit answer the word, in any case, gives the same line as the letter", () => {
    for (const reason of REASONS) {
      for (const a of limitAnswers(reason, routing, scope)) {
        const answers = limitAnswers(reason, routing, scope);
        expect(readAnswer(a.word.toUpperCase(), answers), `${reason} ${a.word}`).toEqual({ line: a.key });
        expect(readAnswer(a.key, answers)).toEqual({ line: a.key });
      }
    }
  });

  it("gate-words: 'retry <text>' keeps the text, as 'r <text>' does", () => {
    const answers = limitAnswers("attempts", routing, scope);
    expect(readAnswer("retry use the other helper", answers)).toEqual({ line: "r use the other helper" });
    expect(readAnswer("Retry  two  words", answers)).toEqual({ line: "r two  words" });
    expect(readAnswer("r use the other helper", answers)).toEqual({ line: "r use the other helper" });
    expect(readAnswer("limit 10", limitAnswers("fuse", routing))).toEqual({ line: "f 10" });
  });

  it("gate-words: an unknown word is refused with the words this gate takes", () => {
    const r = readAnswer("approve", limitAnswers("network", routing));
    expect(r).toEqual({ refused: '"approve" is not an answer at this gate. It takes: retry (r), cancel (c).' });
    const bad = readAnswer("yes", [A.approve, A.reject, A.cancel]);
    expect("refused" in bad && bad.refused).toContain("approve (a), reject (r), cancel (c)");
  });

  it("gate-words: Enter and an unlisted letter go through unchanged", () => {
    expect(readAnswer("", [A.approve])).toEqual({ line: "" });
    expect(readAnswer("x", [A.approve])).toEqual({ line: "x" });
  });

  it("gate-words: the card names the word first, then the letter", () => {
    const answers: CardAnswer[] = [{ ...A.approve, word: "accept" }, A.reject, A.cancel];
    const card = { gate: "accept", run: "r", stage: null, title: "T", facts: [], keep: [], prompts: [{ text: "x", default: null, answers }], source: null, hint: "h" } as const;
    expect(cardText({ ...card, prompts: [{ text: "x", default: null, answers }] })).toContain("accept (a) — approve · reject (r) <text> — reject (a comment follows) · cancel (c) — cancel");
  });
});

describe("gate words: at a gate", () => {
  it("gate-words: the word and the letter give the same gate record at gate:plan-approve", async () => {
    const records: unknown[] = [];
    for (const answer of ["c", "Cancel"]) {
      const r = repo();
      await toPlanApprove(r, [plan()]);
      r.out.length = 0;
      expect(await resumeRun({ ...r.opts(), answers: [answer] }), text(r)).toBe(0);
      const g = r.run().gates.at(-1);
      records.push({ gate: g?.gate, decision: g?.decision, comment: g?.comment });
    }
    expect(records[0]).toEqual({ gate: "gate:plan-approve", decision: "cancel", comment: null });
    expect(records[1]).toEqual(records[0]);
  });

  it("gate-words: 'reject <text>' at gate:plan-approve gives the record of 'r <text>', the text kept", async () => {
    const recs = await sameRecords("gate:plan-approve", ["r make it smaller"], ["Reject make it smaller"], async (answers) => {
      const r = repo();
      await toPlanApprove(r, [plan(), plan()]);
      return { r, code: await resumeRun({ ...r.opts(), answers }) };
    });
    expect(recs).toEqual([{ gate: "gate:plan-approve", decision: "reject", comment: "make it smaller" }]);
  });

  it("gate-words: the word and the letter give the same gate record at gate:answers", async () => {
    const recs = await sameRecords("gate:answers", ["c"], ["CANCEL"], async (answers) => {
      const r = repo();
      r.script([scout(), clarify()]);
      return { r, code: await startRun({ ...r.opts({ gate: answers }), mode: "story", description: TASK_DESC }) };
    });
    expect(recs).toEqual([{ gate: "gate:answers", decision: "cancel", comment: null }]);
  });

  it("gate-words: the word and the letter give the same gate record at gate:spec-approve (first approval)", async () => {
    const recs = await sameRecords("gate:spec-approve", ["a"], ["approve"], async (answers) => {
      const r = await toFirstApproval();
      return { r, code: await resumeRun({ ...r.opts({ gate: answers }) }) };
    });
    expect(recs).toEqual([{ gate: "gate:spec-approve", decision: "approve", comment: null }]);
  });

  it("gate-words: 'restore <text>' at gate:spec-approve after a change gives the record of 'r <text>'", async () => {
    const recs = await sameRecords("gate:spec-approve", ["r the old text was right"], ["restore the old text was right"], async (answers) => {
      const r = await toFirstApproval();
      expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
      write(r.dir, SPEC_PATH, specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line."));
      expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
      expect(r.run().next).toBe("gate:spec-approve");
      return { r, code: await resumeRun({ ...r.opts({ gate: answers }) }) };
    });
    expect(recs.at(-1)).toEqual({ gate: "gate:spec-approve", decision: "restore", comment: "the old text was right" });
  });

  it("gate-words: the word and the letter give the same gate record at gate:accept", async () => {
    const recs = await sameRecords("gate:accept", ["a"], ["Accept"], async (answers) => {
      const r = repo();
      r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
      return { r, code: await startRun({ ...r.opts({ gate: answers }), mode: "task", description: DESC }) };
    });
    expect(recs).toEqual([{ gate: "gate:accept", decision: "accept", comment: null }]);
  });

  it("gate-words: 'fix <text>' at gate:measure gives the record of 'f <text>'", async () => {
    const recs = await sameRecords("gate:measure", ["f make it second"], ["fix make it second"], async (answers) => {
      const r = redRepo();
      r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } }), impl({ writes: { "README.md": "# demo\nsecond\n" } })]);
      expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
      expect(r.run().next).toBe("gate:measure");
      return { r, code: await resumeRun({ ...r.opts({ gate: answers }) }) };
    });
    expect(recs).toEqual([{ gate: "gate:measure", decision: "fix", comment: "make it second" }]);
  });

  it("gate-words: 'retry <text>' at gate:limit gives the record of 'r <text>', and the implementer gets the text", async () => {
    const hints: unknown[] = [];
    const recs = await sameRecords("gate:limit", ["r use the other file", "a"], ["Retry use the other file", "accept"], async (answers) => {
      const r = repo({ test: "test ! -f bad.txt" });
      r.script([impl({ writes: { "bad.txt": "x\n" } }), impl({ writes: { "bad.txt": "y\n" }, model: "opus" }), impl({ deletes: ["bad.txt"], model: "opus" })]);
      expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
      expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "attempts" });
      const code = await resumeRun({ ...r.opts({ gate: answers }) });
      hints.push(r.run().tasks[0]?.humanAnswers);
      return { r, code };
    });
    expect(recs).toEqual([{ gate: "gate:limit", decision: "retry", comment: "use the other file", reason: "attempts" }]);
    expect(hints).toEqual([["use the other file"], ["use the other file"]]);
  });

  it("gate-words: the word and the letter give the same gate record at gate:cleanup-off", async () => {
    const recs = await sameRecords("gate:cleanup-off", ["g", "a"], ["go-on", "accept"], async (answers) => {
      const r = repo();
      r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
      return { r, code: await startRun({ ...r.opts({ gate: answers }), processes: failingPs(), mode: "task", description: DESC }) };
    });
    expect(recs).toEqual([{ gate: "gate:cleanup-off", decision: "go-on", comment: "ps failed" }]);
  });

  it("gate-words: --answer cancel at a stale gate:cleanup-off card cancels, as c does", async () => {
    const recs = await sameRecords("gate:cleanup-off", ["c"], ["cancel"], async (answers) => {
      const r = repo();
      r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
      expect(await startRun({ ...r.opts(), processes: failingPs(), mode: "task", description: DESC }), text(r)).toBe(3);
      return { r, code: await resumeRun({ ...r.opts(), processes: failingPs(null), answers }) };
    });
    expect(recs).toEqual([{ gate: "gate:cleanup-off", decision: "cancel", comment: null }]);
  });

  it("gate-words: an unknown word under --answer is refused with the list, and the gate keeps waiting", async () => {
    const r = repo();
    await toPlanApprove(r, [plan()]);
    r.out.length = 0;
    const before = r.run().gates.length;
    expect(await resumeRun({ ...r.opts(), answers: ["retry"] }), text(r)).toBe(1);
    expect(text(r)).toContain('"retry" is not an answer at this gate. It takes: approve (a), reject (r), cancel (c).');
    expect(r.run().gates).toHaveLength(before);
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("gate-words: an unknown answer at gate:plan-approve prints the card's words", async () => {
    const r = repo();
    await toPlanApprove(r, [plan()]);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["x"] }), text(r)).toBe(1);
    expect(text(r)).toContain("Answer approve (a), reject (r) <comment> or cancel (c).");
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("gate-words: an unknown answer at gate:spec-approve prints the card's words", async () => {
    const r = await toFirstApproval();
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["x"] }), text(r)).toBe(1);
    expect(text(r)).toContain("Answer approve (a), reject (r) <comment> or cancel (c).");
    expect(r.run().next).toBe("gate:spec-approve");
  });

  it("gate-words: an unknown answer at gate:limit prints the card's words", async () => {
    const r = repo({ test: "test ! -f bad.txt" });
    r.script([impl({ writes: { "bad.txt": "x\n" } }), impl({ writes: { "bad.txt": "y\n" }, model: "opus" })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "attempts" });
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["x"] }), text(r)).toBe(1);
    expect(text(r)).toContain("Answer retry (r), fixed (v) or cancel (c).");
    expect(r.run().next).toBe("gate:limit");
  });
});
