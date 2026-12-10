/**
 * grill1: the spec prompt's answers block — main answers, then the minor answers with their marks, then the line
 * that asks for `### Minor decisions`. Spec: docs/specs/grill1/SPEC.md, "The spec prompt", AC-6, AC-10, AC-20.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { specPrompt } from "../../src/run/adapters/prompts/prompts.js";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";
import type { AnswerRecord } from "../../src/run/core/types/types.js";
import { makeFakeExecutable, repo, text, type Json, type Repo } from "./engine-fixture.js";
import { clarify, scout, spec, SPEC_PATH, specMd, TASK_DESC } from "./engine-story-fixture.js";

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "grill1-sp-"));
  mkdirSync(join(dir, ".claude/skills/spec"), { recursive: true });
  writeFileSync(join(dir, ".claude/skills/spec/SKILL.md"), "SKILL for $ARGUMENTS\n");
  return dir;
}

const base = { stage: "A1", title: "T", description: "D" };

/** The Contract's worked case: run.answers after `--answer "m3 only for errors"`. */
const WORKED: AnswerRecord[] = [
  { question: "Which file?", answer: "hello.txt" },
  { question: "Keep the run id in the log line?", answer: "yes, keep it", group: "minor" },
  { question: "Sort the list by name?", answer: "yes, by name", group: "minor" },
  { question: "Print a line for every skipped file?", answer: "only for errors", group: "minor", changed: true },
];

const DECISIONS_LINE =
  "Look at each minor answer again after the main answers: a main answer can change it. In the spec, list every minor decision you took under the heading `### Minor decisions` inside `## Decisions`, one line each, in the order m1, m2, …; write `(overridden)` after each one you decided otherwise than its answer above, with the reason.";

const WORKED_BLOCK = [
  "Main answers (these are the grill; the human answered each):",
  "Q: Which file?",
  "A: hello.txt",
  "",
  "Minor answers (these are the grill too; each is the recommendation unless the human changed it):",
  "- m1: Keep the run id in the log line? — yes, keep it (recommended)",
  "- m2: Sort the list by name? — yes, by name (recommended)",
  "- m3: Print a line for every skipped file? — only for errors (changed by the human)",
  "",
  DECISIONS_LINE,
].join("\n");

const M3 = "- m3: Print a line for every skipped file? — only for errors (changed by the human)";

/** The minor answers block of a prompt, from its heading to the end of the Minor decisions line; "" when absent. */
function minorBlock(p: string): string {
  const s = p.indexOf("Minor answers (");
  const e = p.indexOf(DECISIONS_LINE, s);
  return s < 0 || e < 0 ? "" : p.slice(s, e + DECISIONS_LINE.length);
}

describe("grill1 spec prompt", () => {
  it("grill1 AC-6: the worked case gives the Contract's answers block, before the map and the skill", () => {
    const p = specPrompt(project(), { ...base, answers: WORKED, map: ["- README.md — the readme"] });
    expect(p).toContain(`Description:\nD\n\n${WORKED_BLOCK}\n`);
    expect(p).toContain(M3);
    expect(p.indexOf(DECISIONS_LINE)).toBeLessThan(p.indexOf("README.md — the readme"));
    expect(p.indexOf("README.md — the readme")).toBeLessThan(p.indexOf("The /spec skill follows."));
    expect(p).not.toContain("Answers (these are the grill):");
  });

  it("grill1 AC-6: with only minor records the main block holds (none)", () => {
    const p = specPrompt(project(), { ...base, answers: WORKED.slice(1) });
    expect(p).toContain("Main answers (these are the grill; the human answered each):\n(none)\n\nMinor answers (");
    expect(p).toContain("- m1: Keep the run id in the log line? — yes, keep it (recommended)");
    expect(p).toContain(M3);
  });

  it("grill1 AC-10: records without group and changed are main answers; no minor block", () => {
    const p = specPrompt(project(), { ...base, answers: [{ question: "Which file?", answer: "hello.txt" }, { question: "Which?", answer: "Email" }] });
    expect(p).toContain("Main answers (these are the grill; the human answered each):\nQ: Which file?\nA: hello.txt\n\nQ: Which?\nA: Email\n");
    expect(p).not.toContain("Minor answers");
    expect(p).not.toContain("### Minor decisions");
    expect(p).not.toContain("(overridden)");
  });

  it("grill1 AC-10: with no records the main block holds (none) and there is no minor block", () => {
    const p = specPrompt(project(), { ...base, answers: [] });
    expect(p).toContain("Main answers (these are the grill; the human answered each):\n(none)\n");
    expect(p).not.toContain("Minor answers");
  });
});

const MINOR = [
  { text: "Keep the run id in the log line?", recommended: "yes, keep it" },
  { text: "Sort the list by name?", recommended: "yes, by name" },
  { text: "Print a line for every skipped file?", recommended: "yes, one line each" },
];
/** gate:answers of the worked case: main 1 (Enter), one minor line, Enter, size, stage id. */
const ANSWERS = ["", "m3 only for errors", "", "", ""];

const runJson = (r: Repo): string => join(runDir(r.dir, r.run().id), "run.json");
const prompts = (r: Repo): string[] => r.logged().map((c) => c.prompt ?? "");

describe("grill1 spec prompt in a run", () => {
  beforeAll(makeFakeExecutable);
  afterEach(() => cleanupProjects());

  it("grill1 AC-6: the spec call of the worked case gets the main answer, the minor answers and the Minor decisions line", async () => {
    const r = repo();
    r.script([scout(), clarify({ minor: MINOR }), spec()]);
    expect(await startRun({ ...r.opts({ gate: ANSWERS }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(r.run().answers).toEqual(WORKED);
    const p = prompts(r);
    expect(p.length).toBe(3);
    expect(p[2]).toContain(WORKED_BLOCK);
    expect(p[2]).toContain(M3);
  }, 60_000);

  it("grill1 AC-10: a run with no minor records sends a spec prompt with no minor answers block", async () => {
    const r = repo();
    r.script([scout(), clarify(), spec()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(r.run().answers).toEqual([{ question: "Which file?", answer: "hello.txt" }]);
    const p = prompts(r)[2] ?? "";
    expect(p).toContain("Main answers (these are the grill; the human answered each):\nQ: Which file?\nA: hello.txt\n");
    expect(p).not.toContain("Minor answers");
    expect(p).not.toContain("### Minor decisions");
  }, 60_000);

  it("grill1 AC-10: an old run file's answers load as main answers, and its spec prompt has no minor block", async () => {
    const r = repo();
    r.script([scout(), clarify()]);
    expect(await startRun({ ...r.opts(), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    const id = r.run().id;
    const file = runJson(r);
    const raw = JSON.parse(readFileSync(file, "utf8")) as Json;
    writeFileSync(file, JSON.stringify({ ...raw, answers: [{ question: "Which file?", answer: "hello.txt" }] }));
    const run = readRunStrict(r.dir, id);
    expect(run.answers).toEqual([{ question: "Which file?", answer: "hello.txt" }]);
    const p = specPrompt(r.dir, { ...base, answers: run.answers });
    expect(p).toContain("Q: Which file?\nA: hello.txt");
    expect(p).not.toContain("Minor answers");
  }, 60_000);

  it("grill1 AC-10: a bad group or changed refuses the run file with run.json is malformed: answers", async () => {
    const r = repo();
    r.script([scout(), clarify()]);
    expect(await startRun({ ...r.opts(), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    const id = r.run().id;
    const file = runJson(r);
    const raw = JSON.parse(readFileSync(file, "utf8")) as Json;
    const bad: Json[] = [{ group: "major" }, { group: "minor", changed: false }, { group: "minor", changed: "yes" }, { changed: true }];
    for (const extra of bad) {
      writeFileSync(file, JSON.stringify({ ...raw, answers: [{ question: "q", answer: "a", ...extra }] }));
      expect(() => readRunStrict(r.dir, id), JSON.stringify(extra)).toThrow("run.json is malformed: answers");
    }
  }, 60_000);

  it("grill1 AC-20: a spec re-run after a schema mismatch gets the same minor answers block", async () => {
    const r = repo();
    r.script([scout(), clarify({ minor: MINOR }), { expectRole: "spec", output: { summary: "no path" } }, spec()]);
    expect(await startRun({ ...r.opts({ gate: ANSWERS }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-merge");
    const p = prompts(r);
    expect(p.length).toBe(4);
    expect(minorBlock(p[2] ?? "")).toContain(M3);
    expect(minorBlock(p[3] ?? "")).toBe(minorBlock(p[2] ?? ""));
  }, 60_000);

  it("grill1 AC-20: a spec re-run after a bounds problem gets the same minor answers block", async () => {
    const r = repo();
    r.script([scout(), clarify({ minor: MINOR }), spec({ writes: {} }), spec()]);
    expect(await startRun({ ...r.opts({ gate: ANSWERS }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-merge");
    const p = prompts(r);
    expect(p.length).toBe(4);
    expect(p[3]).toContain("does not exist; write the spec there");
    expect(minorBlock(p[2] ?? "")).toContain(M3);
    expect(minorBlock(p[3] ?? "")).toBe(minorBlock(p[2] ?? ""));
  }, 60_000);

  it("grill1 AC-20: a spec run after a spec-approve reject gets the same minor answers block and the comment", async () => {
    const r = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", "release/1.0");
    r.script([scout(), clarify({ minor: MINOR }), spec(), spec({ writes: { [SPEC_PATH]: `${specMd()}\nOne more line.\n` } })]);
    expect(await startRun({ ...r.opts({ gate: ANSWERS }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    expect(await resumeRun({ ...r.opts({ gate: ["r say who greets"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    const p = prompts(r);
    expect(p.length).toBe(4);
    expect(p[3]).toContain("FROM THE HUMAN: say who greets");
    expect(minorBlock(p[2] ?? "")).toContain(M3);
    expect(minorBlock(p[3] ?? "")).toBe(minorBlock(p[2] ?? ""));
  }, 60_000);

  it("grill1 AC-20: a spec retry after gate:limit (decision) holds the FROM THE HUMAN answer and the changed minor line", async () => {
    const r = repo();
    r.script([scout(), clarify({ minor: MINOR }), spec({ writes: {}, needs: ["Which greeting language?"] }), spec()]);
    expect(await startRun({ ...r.opts({ gate: [...ANSWERS, "r", "English"] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-merge");
    const p = prompts(r);
    expect(p.length).toBe(4);
    expect(p[2]).toContain(M3);
    expect(p[3]).toContain(M3);
    expect(p[3]).toContain("### Minor decisions");
    expect(p[3]).toContain("FROM THE HUMAN: you asked: Which greeting language?; the answer: English");
    expect(minorBlock(p[3] ?? "")).toBe(minorBlock(p[2] ?? ""));
  }, 60_000);
});
