/** findings1 Task 2: a run that only `lint` checked has no guarantees, and the end run text names the permissions of humans. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { doneLines } from "../../src/runner/story-lines.js";
import { endText, permitsOf, type EndFacts } from "../../src/runner/story-text.js";
import { board, cleanProjects, copy, project, ROLES, type Json } from "./fixtures.js";
import { play, put, repo, workflows, writes, type Play } from "./cycle-fixtures.js";
import { cleanFakes, reviewWith } from "./role-fixtures.js";
import { runIds, story, storyRepo, task } from "./story-fixtures.js";

const temp: string[] = [];
afterEach(() => {
  cleanProjects();
  cleanFakes();
  for (const d of temp.splice(0)) rmSync(d, { recursive: true, force: true });
});

const LINT_ONLY = "only lint ran after the code was written, no test: this run has no guarantees";
const NONE = "no check ran after the code was written: this run has no guarantees";
const code = { step: "code", role: "implementer" };
const commit = { step: "commit" };

async function ended(steps: Json[], verify?: string, gates?: Json): Promise<{ guaranteed: boolean; warnings: string[] }> {
  const dir = repo({ workflows: workflows(steps), ...(gates === undefined ? {} : { gates }) });
  const { answer } = await play(dir, { implementer: [writes(dir)] }, verify === undefined ? {} : { task: { verify } });
  if (answer.kind !== "done") throw new Error(`not done: ${JSON.stringify(answer)}`);
  return { guaranteed: answer.guaranteed, warnings: answer.warnings };
}

describe("findings1 AC-5: the label of a run that only lint checked", () => {
  it("findings1 AC-5: code, lint green, commit: done, not guaranteed, with the lint warning", async () => {
    const r = await ended([code, { step: "lint", run: ["lint"] }, commit]);
    expect(r.guaranteed).toBe(false);
    expect(r.warnings).toContain(LINT_ONLY);
    expect(r.warnings).not.toContain(NONE);
  });

  it("findings1 AC-5: lint and a green verify: guaranteed", async () => {
    const r = await ended([code, { step: "checks", run: ["lint", "task-verify"] }, commit]);
    expect(r.guaranteed).toBe(true);
    expect(r.warnings).not.toContain(LINT_ONLY);
  });

  it("findings1 AC-5: lint and related that found no file: not guaranteed", async () => {
    const r = await ended([code, { step: "checks", run: ["lint", "related"] }, commit]);
    expect(r.guaranteed).toBe(false);
    expect(r.warnings).toContain(LINT_ONLY);
  });

  it("findings1 AC-5: a green verify whose text is the text of lint: not guaranteed", async () => {
    const r = await ended([code, { step: "checks", run: ["task-verify"] }, commit], "sh mark.sh lint");
    expect(r.guaranteed).toBe(false);
    expect(r.warnings).toContain(LINT_ONLY);
  });

  it("findings1 AC-5: no command at all keeps the text of today", async () => {
    const r = await ended([code, commit]);
    expect(r.guaranteed).toBe(false);
    expect(r.warnings).toContain(NONE);
  });

  it("findings1 AC-5: only documentation changed: guaranteed", async () => {
    const dir = repo({ workflows: workflows([{ step: "docs", role: "documenter" }, { step: "lint", run: ["lint"] }, commit]) });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ ...ROLES, documenter: { agent: "claude-code", model: "sonnet", writes: ["docs"] } }));
    const doc: Play = () => {
      put(dir, "README.md", "docs\n");
      return { kind: "ok" };
    };
    const { answer } = await play(dir, { documenter: [doc] });
    if (answer.kind !== "done") throw new Error(`not done: ${answer.kind}`);
    expect(answer.guaranteed).toBe(true);
  });
});

describe("findings1 AC-5: agent-stack switchboard follows the rule of the names", () => {
  const only = (): string => {
    const p = copy({ task: { attempts: 2, steps: [{ step: "code", role: "implementer" }, { step: "lint", run: ["lint"] }, { step: "commit" }] } });
    return project({ workflows: p });
  };

  it("findings1 AC-5: the warning, the short text in the diagram, and exit 0", async () => {
    const dir = only();
    const r = await board(dir);
    expect(r.code).toBe(0);
    expect(r.text).toContain('step "code" writes code; only lint after it, no test: this workflow has no guarantees');
    const d = await board(dir, true);
    expect(d.code).toBe(0);
    expect(d.text).toContain('only lint after #quot;code#quot;:<br/>this workflow has no guarantees');
  });
});

describe("findings1 AC-4: the story line about runs with no guarantees", () => {
  it("findings1 AC-4: the line names the runs and sends to their warnings", () => {
    const lines = doneLines({ again: false, tasks: 1, runs: 2, fixRuns: 0, commits: [], minutes: 0, cost: "0", notRun: [], unguarded: ["r-1", "r-2"] });
    expect(lines).toContain("no guarantees: r-1, r-2; the warnings of each run say why");
  });
});

describe("findings1 AC-3 and AC-8: the end text names the permissions of humans", () => {
  const facts = (allowed: EndFacts["allowed"]): EndFacts => ({
    paths: { plan: "p.md", spec: "s.md" },
    tasks: [{ n: "1", title: "one", workflow: "task", criteria: "AC-1", text: "t", verify: "v" }],
    commits: {},
    byHand: [],
    fixCommits: [],
    allowed,
  });
  const SENTENCE = "Do not report that these files changed. Report a check that is gone or weaker and that the spec does not explain.";

  it("findings1 AC-3: two runs with a permission: two lines in the order of the runs, then the sentence", () => {
    const text = endText(facts([{ run: "r-a", paths: ["a.test.ts", "b.test.ts"] }, { run: "r-b", paths: ["c.test.ts"] }]));
    const at = (s: string): number => text.indexOf(s);
    expect(text).toContain("- a human allowed run r-a to change old tests: a.test.ts, b.test.ts\n- a human allowed run r-b to change old tests: c.test.ts\n" + SENTENCE);
    expect(at("- Task 1")).toBeLessThan(at("- a human allowed run r-a"));
    expect(at(SENTENCE)).toBeLessThan(at("Look for:"));
  });

  it("findings1 AC-8: one of three runs cannot be read: its line, and the sentence after the last line", () => {
    const text = endText(facts([{ run: "r-a", paths: ["a.test.ts"] }, { run: "r-b", paths: null }]));
    expect(text).toContain("- a human allowed run r-a to change old tests: a.test.ts\n- the permission file of run r-b cannot be read\n" + SENTENCE);
  });

  it("findings1 AC-8: only a file that cannot be read: its line and no sentence", () => {
    const text = endText(facts([{ run: "r-b", paths: null }]));
    expect(text).toContain("- the permission file of run r-b cannot be read");
    expect(text).not.toContain(SENTENCE);
  });

  it("findings1 AC-3: with no permission the text is the text of today", () => {
    expect(endText(facts([]))).toBe(endText({ ...facts([]), allowed: undefined }));
    expect(endText(facts([]))).not.toContain("a human allowed");
  });

  it("findings1 AC-3: permitsOf reads the files of the runs, in order, and leaves out a run with none", () => {
    const dir = mkdtempSync(join(tmpdir(), "findings1-permit-"));
    temp.push(dir);
    mkdirSync(join(dir, ".agents/accepted"), { recursive: true });
    const permit = (id: string, paths: string[]): void =>
      writeFileSync(join(dir, `.agents/accepted/${id}.tests.json`), JSON.stringify({ version: 1, run: id, paths, time: "2026-12-23T00:00:00Z" }));
    permit("r-1", ["a.test.ts"]);
    writeFileSync(join(dir, ".agents/accepted/r-3.tests.json"), "not json");
    expect(permitsOf(dir, [{ id: "r-1" }, { id: "r-2" }, { id: "r-3" }])).toEqual([
      { run: "r-1", paths: ["a.test.ts"] },
      { run: "r-3", paths: null },
    ]);
  });

  it("findings1 AC-8: a story whose permission file cannot be read still starts the end run, and the text says so", async () => {
    const dir = await storyRepo({ fixes: 0 });
    const red = reviewWith({ findings: [{ severity: "critical", text: "the sum is wrong" }] });
    const first = await story(dir, [...task(1), ...task(2), red]);
    expect(first.code).not.toBe(0);
    const id = runIds(dir)[0]!;
    mkdirSync(join(dir, ".agents/accepted"), { recursive: true });
    writeFileSync(join(dir, `.agents/accepted/${id}.tests.json`), "not json");
    const again = await story(dir, [reviewWith()], { from: "end" });
    expect(again.code).toBe(0);
    const prompt = again.log[0]?.prompt ?? "";
    expect(prompt).toContain(`- the permission file of run ${id} cannot be read`);
  });
});
