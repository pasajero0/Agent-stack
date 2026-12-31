/** onloop2 AC-1, AC-2, AC-7, AC-8, AC-9, AC-10: the story report says only facts about what the runs did. */
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { markPath } from "../../src/guards/acceptance-mark.js";
import { releaseLock } from "../../src/runner/lock-file.js";
import { acquireLock } from "../../src/shared/run-mark.js";
import { doneOf } from "../../src/runner/story-done.js";
import { doneLines } from "../../src/runner/story-lines.js";
import { next, type RunView, type StoryRun } from "../../src/runner/story-next.js";
import { prepareStory } from "../../src/runner/story-plan.js";
import { reportLine } from "../../src/runner/story-report.js";
import { span } from "../../src/runner/story-report-span.js";
import type { StoryState } from "../../src/runner/story-state.js";
import { viewsOf } from "../../src/runner/story-views.js";
import { git } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, runIds, runState, saveRunState, stateOf, story, storyRepo, task } from "./story-fixtures.js";

const WF = ".claude/tmp/workflow-runs";
const SPEC = "r-20261217-080000";
const T1 = "r-20261217-100001";
const T2 = "r-20261217-100002";
const F2 = "r-20261217-100007";
const OUTSIDE = "r-20261217-999999";

const extra: string[] = [];

afterEach(() => {
  cleanProjects();
  cleanFakes();
  for (const d of extra.splice(0)) rmSync(d, { recursive: true, force: true });
});

const run = (id: string, kind: StoryRun["kind"], n?: string): StoryRun => (n === undefined ? { id, kind } : { id, kind, task: n });

const reportPath = (dir: string): string => join(dir, WF, `story-${PLAN_ID}.report.md`);

/** The lines of one part of the report, between its heading and the next one. */
function part(text: string, heading: string): string[] {
  const lines = text.split("\n");
  const rest = lines.slice(lines.indexOf(`## ${heading}`) + 1);
  const to = rest.findIndex((l) => l.startsWith("## "));
  return (to === -1 ? rest : rest.slice(0, to)).filter((l) => l !== "");
}

function writeJournal(dir: string, id: string, lines: object[]): void {
  mkdirSync(join(dir, WF, id), { recursive: true });
  writeFileSync(join(dir, WF, id, "journal.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
}

interface Over extends Partial<StoryState> {
  result?: string;
}

/** The report of a story whose state is made by hand, with the views as a parameter; `before` runs after `prepareStory` and before the report. */
function reportWith(dir: string, runs: StoryRun[], views: Record<string, RunView>, over: Over = {}, before: () => void = () => {}): string {
  const prepared = prepareStory(dir, PLAN_ID, null, undefined);
  if (!prepared.ok) throw new Error(prepared.reasons.join("; "));
  const { result = "story done", ...state } = over;
  const st: StoryState = { version: 1, plan: PLAN_ID, branch: "feat/x", began: git(dir, "rev-parse", "HEAD"), byHand: [], runs, ...state };
  before();
  const line = reportLine({ dir, plan: prepared.plan, st, views, result });
  expect(line).toMatch(/^report: /);
  return readFileSync(reportPath(dir), "utf8");
}

const taskLine = (text: string, n: string): string => text.split("\n").find((l) => l.startsWith(`- task ${n},`)) ?? "";

const stepOf = (over: object = {}): object => ({ type: "step", time: "2026-12-17T10:00:00.000Z", workflow: "task", step: "write", attempt: 1, seconds: 60, outcome: "green", role: "implementer", model: "m", commit: null, cost: 1, calls: 1, ...over });

const commit = (dir: string, subject: string, runId?: string): string => {
  git(dir, "commit", "--allow-empty", "-q", "-m", subject, ...(runId === undefined ? [] : ["-m", `Run: ${runId}`]));
  return git(dir, "rev-parse", "HEAD");
};

const undoLine = (text: string, sha: string, subject: string): string | undefined => part(text, "To undo").find((l) => l.startsWith(`- ${sha.slice(0, 7)} \`${subject}\`: `));

describe("onloop2 AC-7: a killed run and no guarantees", () => {
  it("onloop2 AC-7: a killed run says ended with no answer, also when the last answer line says done", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [stepOf(), { type: "answer", kind: "done", warnings: [] }]);
    const text = reportWith(dir, [run(T1, "task", "1")], { [T1]: { kind: "open", killed: true } });
    expect(taskLine(text, "1")).toContain(": ended with no answer; ");
  });

  it("onloop2 AC-7: a run with a live lock stays at work in another process", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [stepOf(), { type: "answer", kind: "done", warnings: [] }]);
    const text = reportWith(dir, [run(T1, "task", "1")], { [T1]: { kind: "alive", pid: process.pid } });
    expect(taskLine(text, "1")).toContain(": at work in another process; ");
  });

  it("onloop2 AC-7: an open run with no key keeps the words of its journal: stopped with <name>", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [stepOf(), { type: "answer", kind: "stop", name: "old-test", reason: "x", questions: [], warnings: [] }]);
    const text = reportWith(dir, [run(T1, "task", "1")], { [T1]: { kind: "open" } });
    expect(taskLine(text, "1")).toContain(": stopped with old-test; ");
  });

  it("onloop2 AC-7: the story still stops at a killed run", () => {
    const r = run(T1, "task", "1");
    const got = next({ tasks: ["1"], byHand: [], runs: [r], views: { [T1]: { kind: "open", killed: true } }, fixesLeft: 1, just: null });
    expect(got).toEqual({ kind: "stop", code: 3, why: "open", run: r });
  });

  it("onloop2 AC-7: viewsOf gives killed for a state running with no live lock, alive for a live lock, open for stopped", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), reviewWith()]);
    const st = stateOf(dir) as unknown as StoryState;
    const id = runIds(dir)[0]!;
    const views = (): Record<string, RunView> => viewsOf(dir, st.runs, () => ({ leaveOut: [], reviewBase: undefined }));
    saveRunState(dir, id, { ...runState(dir, id), status: "running", stop: null });
    expect(views()[id]).toEqual({ kind: "open", killed: true });
    expect(acquireLock(dir, id, process.pid)).toBe(true);
    try {
      expect(views()[id]).toEqual({ kind: "alive", pid: process.pid });
    } finally {
      releaseLock(dir);
    }
    saveRunState(dir, id, { ...runState(dir, id), status: "stopped" });
    expect(views()[id]).toEqual({ kind: "open" });
  });

  it("onloop2 AC-7: a journal with only a start line with guaranteed false gives had no guarantees", async () => {
    const dir = await storyRepo();
    writeJournal(dir, T1, [{ type: "start", guaranteed: false }]);
    const text = reportWith(dir, [run(T1, "task", "1")], {});
    expect(part(text, "Warnings and what is not proven").some((l) => l.startsWith("- ") && l.endsWith(" had no guarantees") && l.includes(T1))).toBe(true);
  });
});

describe("onloop2 AC-1: the commits of a run and the label of a commit", () => {
  it("onloop2 AC-1: the commits of a done view that are not in the step lines come into the task line and To undo", async () => {
    const dir = await storyRepo();
    const began = git(dir, "rev-parse", "HEAD");
    const sha = commit(dir, "feat: only in the view");
    writeJournal(dir, T1, [stepOf()]);
    const text = reportWith(dir, [run(T1, "task", "1")], { [T1]: { kind: "done", commits: [sha] } }, { began });
    expect(taskLine(text, "1")).toContain(`commits ${sha.slice(0, 7)}`);
    expect(undoLine(text, sha, "feat: only in the view")).toBe(`- ${sha.slice(0, 7)} \`feat: only in the view\`: task 1`);
  });

  it("onloop2 AC-1: the run trailer gives the label of a run of the story, a forgotten run, and by hand for the plan run and the spec run", async () => {
    const dir = await storyRepo();
    const began = git(dir, "rev-parse", "HEAD");
    const made = {
      story: commit(dir, "feat: a", T1),
      forgotten: commit(dir, "feat: b", F2),
      plan: commit(dir, "feat: c", PLAN_ID),
      spec: commit(dir, "feat: d", SPEC),
      outside: commit(dir, "feat: e", OUTSIDE),
      bad: commit(dir, "feat: f", "not-a-run"),
    };
    writeJournal(dir, PLAN_ID, [{ type: "answer", kind: "done", warnings: [], after: SPEC }]);
    writeJournal(dir, T1, [stepOf()]);
    const text = reportWith(dir, [run(T1, "task", "1")], {}, { began, forgotten: [run(F2, "task", "2")] });
    expect(undoLine(text, made.story, "feat: a")).toBe(`- ${made.story.slice(0, 7)} \`feat: a\`: task 1`);
    expect(undoLine(text, made.forgotten, "feat: b")).toBe(`- ${made.forgotten.slice(0, 7)} \`feat: b\`: task 2, forgotten by --from`);
    expect(undoLine(text, made.plan, "feat: c")).toBe(`- ${made.plan.slice(0, 7)} \`feat: c\`: by hand`);
    expect(undoLine(text, made.spec, "feat: d")).toBe(`- ${made.spec.slice(0, 7)} \`feat: d\`: by hand`);
    expect(undoLine(text, made.outside, "feat: e")).toBe(`- ${made.outside.slice(0, 7)} \`feat: e\`: run ${OUTSIDE}, not of this story`);
    expect(undoLine(text, made.bad, "feat: f")).toBe(`- ${made.bad.slice(0, 7)} \`feat: f\`: by hand`);
  });
});

describe("onloop2 AC-9: git log", () => {
  it("onloop2 AC-9: a signature line of git is no commit", async () => {
    const dir = await storyRepo();
    const began = git(dir, "rev-parse", "HEAD");
    commit(dir, "feat: signed");
    const raw = git(dir, "cat-file", "commit", "HEAD");
    const at = raw.indexOf("\n\n");
    const signed = `${raw.slice(0, at)}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n -----END PGP SIGNATURE-----${raw.slice(at)}\n`;
    const tmp = mkdtempSync(join(tmpdir(), "onloop2-sig-"));
    extra.push(tmp);
    writeFileSync(join(tmp, "commit.txt"), signed);
    writeFileSync(join(tmp, "gpg.sh"), "#!/bin/sh\necho 'gpg: Signature made today' >&2\nexit 0\n");
    chmodSync(join(tmp, "gpg.sh"), 0o755);
    const sha = git(dir, "hash-object", "-t", "commit", "-w", join(tmp, "commit.txt"));
    git(dir, "update-ref", "HEAD", sha);
    git(dir, "config", "gpg.program", join(tmp, "gpg.sh"));
    git(dir, "config", "log.showSignature", "true");
    const text = reportWith(dir, [], {}, { began });
    const lines = part(text, "To undo");
    expect(lines.some((l) => l.includes("Signature made"))).toBe(false);
    expect(undoLine(text, sha, "feat: signed")).toBe(`- ${sha.slice(0, 7)} \`feat: signed\`: by hand`);
  });

  it("onloop2 AC-9: a subject with U+001E is one commit, shown with a space", async () => {
    const dir = await storyRepo();
    const began = git(dir, "rev-parse", "HEAD");
    const sha = commit(dir, "feat: a\u001eb");
    const text = reportWith(dir, [], {}, { began });
    expect(undoLine(text, sha, "feat: a b")).toBe(`- ${sha.slice(0, 7)} \`feat: a b\`: by hand`);
  });
});

describe("onloop2 AC-2: the cost of more runs", () => {
  /** The costs of the role steps of a run: the first gets `cost`, each other one 0. */
  function setCost(dir: string, id: string, cost: number | null): void {
    const file = join(dir, WF, id, "journal.jsonl");
    const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    let first = true;
    for (const l of lines) {
      if (l["type"] !== "step" || l["role"] === null) continue;
      l["cost"] = first ? cost : 0;
      first = false;
    }
    writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  }

  async function ranStory(costs: (number | null)[]): Promise<{ story: string; cost: string }> {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), reviewWith()]);
    const ids = runIds(dir);
    ids.forEach((id, i) => setCost(dir, id, i < costs.length ? (costs[i] as number | null) : 0));
    const prepared = prepareStory(dir, PLAN_ID, null, undefined);
    if (!prepared.ok) throw new Error(prepared.reasons.join("; "));
    const st = stateOf(dir) as unknown as StoryState;
    const views = viewsOf(dir, st.runs, () => ({ leaveOut: [], reviewBase: undefined }));
    const where = { dir, plan: prepared.plan, st };
    const cost = doneLines(doneOf(where, views, false)).find((l) => l.startsWith("cost:")) ?? "";
    expect(reportLine({ ...where, views, result: "story done" })).toMatch(/^report: /);
    const text = readFileSync(reportPath(dir), "utf8");
    return { story: text.split("\n").find((l) => l.startsWith("- story: ")) ?? "", cost };
  }

  it("onloop2 AC-2: three runs of 1.004, 2.004 and 3.004 give $6.01 in the report and in the line cost", async () => {
    const r = await ranStory([1.004, 2.004, 3.004]);
    expect(r.cost).toBe("cost: $6.01");
    expect(r.story.startsWith("- story: ")).toBe(true);
    expect(r.story).toContain(", $6.01, ");
  });

  it("onloop2 AC-2: a cost that is not known stays not known in the report and in the line cost", async () => {
    const r = await ranStory([1.004, null, 3.004]);
    expect(r.cost).toBe("cost: not known for some calls");
    expect(r.story).not.toContain("$");
    expect(r.story).toContain(", not known, ");
  });
});

describe("onloop2 AC-8: the plan run and the spec run", () => {
  it("onloop2 AC-8: a plan journal that is missing, and a mark that is missing, are two warnings; the spec run is not known", async () => {
    const dir = await storyRepo();
    const mark = markPath(dir, PLAN_ID);
    const text = reportWith(dir, [], {}, {}, () => {
      rmSync(join(dir, WF, PLAN_ID, "journal.jsonl"), { force: true });
      rmSync(mark, { force: true });
    });
    const lines = part(text, "Warnings and what is not proven");
    expect(lines).toContain(`- ${PLAN_ID}: its journal is missing`);
    expect(lines).toContain(`- ${PLAN_ID}: its acceptance mark is missing`);
    expect(lines.some((l) => l.startsWith(`- ${SPEC}`))).toBe(false);
  });

  it("onloop2 AC-8: a spec run with no journal and no mark gets both warnings", async () => {
    const dir = await storyRepo();
    writeJournal(dir, PLAN_ID, [{ type: "answer", kind: "done", warnings: [], after: SPEC }]);
    const lines = part(reportWith(dir, [], {}), "Warnings and what is not proven");
    expect(lines).toContain(`- ${SPEC}: its journal is missing`);
    expect(lines).toContain(`- ${SPEC}: its acceptance mark is missing`);
    expect(lines).not.toContain(`- ${PLAN_ID}: its journal is missing`);
  });

  it("onloop2 AC-8: a run of the story with no journal and no state gets no such line", async () => {
    const dir = await storyRepo();
    const lines = part(reportWith(dir, [run(T2, "task", "2")], {}), "Warnings and what is not proven");
    expect(lines.some((l) => l.startsWith(`- ${T2}`))).toBe(false);
  });
});

describe("onloop2 AC-10: unsafe characters and the fence", () => {
  it("onloop2 AC-10: the line result is one line, with a space for a line break, U+2028 and U+202E", async () => {
    const dir = await storyRepo();
    const text = reportWith(dir, [], {}, { result: "stopped: a\nb c‮d" });
    expect(text.split("\n").filter((l) => l.startsWith("- result:"))).toEqual(["- result: stopped: a b c d"]);
  });

  it("onloop2 AC-10: a quote with 500 000 rows of backticks is written, and its fence is one backtick longer than a row", () => {
    const flat = "` ".repeat(500_000);
    expect(span(flat)).toBe(`\`\` ${flat} \`\``);
  });

  it("onloop2 AC-10: a quote of 1 000 000 characters is written with no error", async () => {
    const dir = await storyRepo();
    const big = "x".repeat(1_000_000);
    expect(span(big)).toBe(`\`${big}\``);
    const text = reportWith(dir, [], {}, { result: big });
    expect(text.split("\n").find((l) => l.startsWith("- result:"))?.length).toBe("- result: ".length + 1_000_000);
  });
});
