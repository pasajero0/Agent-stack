/** onloop1 AC-6, AC-13: the story report says what is done, what is not proven and how to undo it, and a report that fails changes nothing else. */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";
import { resumeWorkflow } from "../../src/runner/resume.js";
import { jobOfState, prepareResume } from "../../src/runner/resume-checks.js";
import { commitFile } from "./gate-fixtures.js";
import { git, ok, quiet } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { journalLines, journalOf, launch, RID, stateFileOf } from "./resume-fixtures.js";
import { oldTestStop } from "./resume-more-fixtures.js";
import { cleanFakes, doneWith, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, folders, planText, runIds, saveState, stateOf, story, storyRepo, task, writesFile } from "./story-fixtures.js";

// Two tests run whole stories and need more than 15 s when many test files run at once (load, not a hang).
vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const WF = ".claude/tmp/workflow-runs";
const SPEC_ID = "r-20261217-080000";
const END = reviewWith();
const RED = reviewWith({ findings: [{ severity: "critical", text: "the sum is wrong" }] });
const blocked = doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?"] });

const reportOf = (dir: string): string => readFileSync(join(dir, WF, `story-${PLAN_ID}.report.md`), "utf8");

/** The lines of one part of the report, between its heading and the next one. */
function part(text: string, heading: string): string[] {
  const lines = text.split("\n");
  const from = lines.indexOf(`## ${heading}`);
  const rest = lines.slice(from + 1);
  const to = rest.findIndex((l) => l.startsWith("## "));
  return (to === -1 ? rest : rest.slice(0, to)).filter((l) => l !== "");
}

/** The lines of the head: from the title to the first part. */
const head = (text: string): string[] => text.split("\n").slice(0, text.split("\n").findIndex((l) => l.startsWith("## "))).filter((l) => l !== "");

const lineOf = (lines: string[], start: string): string => lines.find((l) => l.startsWith(start)) ?? "";

function writeJournal(dir: string, id: string, lines: object[]): void {
  mkdirSync(join(dir, WF, id), { recursive: true });
  writeFileSync(join(dir, WF, id, "journal.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
}

const readLines = (dir: string, id: string): Json[] =>
  readFileSync(join(dir, WF, id, "journal.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);

const stepOf = (seconds: number, cost: number, commit: string | null): Json => ({ type: "step", role: "implementer", seconds, cost, calls: 1, commit, warnings: [] });

/** The journal of a run made new: one step line of known numbers, with the first commit of the old one, and the old answer line with `over`. */
function remake(dir: string, id: string, seconds: number, cost: number, over: Json = {}): void {
  const old = readLines(dir, id);
  const commit = old.map((l) => l.commit).find((c) => typeof c === "string") ?? null;
  const answer = old.filter((l) => l.type === "answer").at(-1);
  writeJournal(dir, id, [stepOf(seconds, cost, commit), ...(answer === undefined ? [] : [{ ...answer, ...over }])]);
}

/** The plan run of the fixtures gets numbers and the key `after`; the spec run has its own journal. */
function numbered(dir: string): void {
  const old = readLines(dir, PLAN_ID);
  const commit = old.find((l) => typeof l.commit === "string")?.commit as string;
  writeJournal(dir, PLAN_ID, [stepOf(60, 1, commit), { type: "answer", workflow: "plan", kind: "done", commit, after: SPEC_ID, steps: 1, warnings: [] }]);
  writeJournal(dir, SPEC_ID, [stepOf(120, 3, null), { type: "answer", workflow: "spec", kind: "done", commit: null, steps: 1, warnings: [] }]);
}

const short = (dir: string, rev: string): string => git(dir, "rev-parse", "--short=7", rev);

describe("onloop1 AC-6: a story that is done writes the report", () => {
  it("onloop1 AC-6: a done story of two tasks: the report line comes before the last block, and the head, the tasks and the commits are told", async () => {
    const dir = await storyRepo();
    const began = git(dir, "rev-parse", "HEAD");
    const r = await story(dir, [...task(1), ...task(2), END]);
    expect(r.code).toBe(0);
    expect(r.lines.indexOf(`report: ${WF}/story-${PLAN_ID}.report.md`)).toBeGreaterThanOrEqual(0);
    expect(r.lines.indexOf(`report: ${WF}/story-${PLAN_ID}.report.md`)).toBe(r.lines.indexOf("story done") - 1);
    const text = reportOf(dir);
    const h = head(text);
    expect(h[0]).toBe(`# Report of the story ${PLAN_ID}`);
    expect(h).toContain("- result: story done");
    expect(h).toContain("- branch: feat/x; the runner did not push it");
    expect(h).toContain("- tasks: 2 of 2 done");
    const [id1, id2, endId] = runIds(dir) as [string, string, string];
    const done = part(text, "Done, point by point");
    const commit1 = short(dir, "HEAD~1");
    expect(lineOf(done, "- task 1,")).toMatch(new RegExp(`: done; criteria AC-1; commits ${short(dir, "HEAD~1")}; .*; runs ${id1}$`));
    expect(lineOf(done, "- task 2,")).toContain(`; runs ${id2}`);
    expect(lineOf(done, "- end run")).toContain(`end run ${endId}: done;`);
    const undo = part(text, "To undo");
    expect(undo[0]).toBe(`- the whole story: \`git revert --no-edit ${began.slice(0, 7)}..${short(dir, "HEAD")}\``);
    expect(undo[1]).toBe(`- ${short(dir, "HEAD")} \`feat(task): change 2\`: task 2`);
    expect(undo[2]).toBe(`- ${commit1} \`feat(task): change 1\`: task 1`);
    expect(undo.at(-1)).toMatch(/^- before the story: plan run [0-9a-f]{7}; spec run not known$/);
  });

  it("onloop1 AC-6: the minutes and the cost of each run and of the story come from the step lines", async () => {
    const dir = await storyRepo();
    numbered(dir);
    await story(dir, [...task(1), ...task(2), END]);
    const [id1, id2, endId] = runIds(dir) as [string, string, string];
    remake(dir, id1, 60, 1.5);
    remake(dir, id2, 120, 2.5);
    remake(dir, endId, 60, 0.5);
    const again = await story(dir, []);
    expect(again.code).toBe(0);
    const text = reportOf(dir);
    const h = head(text);
    expect(h).toContain("- story: 4.0 min, $4.50, 3 runs");
    expect(h).toContain(`- plan run ${PLAN_ID}: 1.0 min, $1.00; spec run ${SPEC_ID}: 2.0 min, $3.00`);
    const done = part(text, "Done, point by point");
    expect(lineOf(done, "- task 1,")).toContain("; 1.0 min, $1.50;");
    expect(lineOf(done, "- task 2,")).toContain("; 2.0 min, $2.50;");
    expect(lineOf(done, "- end run")).toContain("; 1.0 min, $0.50");
    expect(part(text, "To undo").at(-1)).toMatch(/spec run not known$/);
  });

  it("onloop1 AC-6: a run with no known cost says not known, never 0; a step line with a wrong field is not counted", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const [id1, id2] = runIds(dir) as [string, string];
    writeJournal(dir, id1, [{ type: "step", role: "implementer", seconds: 60, cost: null, calls: null, commit: null, warnings: [] }, ...readLines(dir, id1).filter((l) => l.type === "answer")]);
    writeJournal(dir, id2, [{ type: "step", role: "implementer", seconds: "slow", cost: 1, calls: 1, commit: null, warnings: [] }, ...readLines(dir, id2).filter((l) => l.type === "answer")]);
    await story(dir, []);
    const text = reportOf(dir);
    const done = part(text, "Done, point by point");
    expect(lineOf(done, "- task 1,")).toContain("; 1.0 min, not known;");
    expect(lineOf(done, "- task 2,")).toContain("; not known, $1.00;");
    expect(head(text)).toContain("- story: not known, not known, 3 runs");
  });

  it("onloop1 AC-6: a story that stopped at task 1 says stopped with its name, task 2 not started, and the commands that did not run", async () => {
    const dir = await storyRepo();
    const r = await story(dir, [blocked]);
    expect(r.code).toBe(3);
    const text = reportOf(dir);
    expect(head(text).find((l) => l.startsWith("- result:"))).toMatch(/^- result: stopped: task 1 \(run r-\d{8}-\d{6}\) stopped; answer it as the lines above say$/);
    const done = part(text, "Done, point by point");
    expect(lineOf(done, "- task 1,")).toContain(": stopped with blocked; criteria AC-1;");
    expect(lineOf(done, "- task 2,")).toMatch(/: not started; criteria AC-2$/);
    expect(part(text, "Warnings and what is not proven")).toContain("- no end run ran: test");
    expect(r.lines.at(-3)).toMatch(/^report: /);
  });

  it("onloop1 AC-6: a killed run, a run with a lost commit and a run that did not start each have their own word", async () => {
    const killed = await storyRepo();
    await story(killed, [blocked]);
    const id = runIds(killed)[0]!;
    writeJournal(killed, id, readLines(killed, id).filter((l) => l.type !== "answer"));
    writeFileSync(join(killed, WF, id, "state.json"), JSON.stringify({ ...(JSON.parse(readFileSync(join(killed, WF, id, "state.json"), "utf8")) as Json), status: "running", stop: null }));
    await story(killed, []);
    expect(lineOf(part(reportOf(killed), "Done, point by point"), "- task 1,")).toContain(": ended with no answer;");

    const lost = await storyRepo();
    await story(lost, [...task(1), ...task(2), END]);
    const gone = short(lost, "HEAD~1");
    git(lost, "reset", "-q", "--hard", "HEAD~1");
    const again = await story(lost, [...task(2)]);
    expect(again.code).toBe(1);
    expect(lineOf(part(reportOf(lost), "Done, point by point"), "- task 2,")).toContain(": not counted: the commit");

    const none = await storyRepo();
    writeFileSync(join(none, "dirty.txt"), "x\n");
    const first = await story(none, [...task(1)]);
    expect(first.code).toBe(1);
    const noRun = part(reportOf(none), "Done, point by point");
    expect(lineOf(noRun, "- task 1,")).toContain(": did not start;");
    expect(part(reportOf(none), "Warnings and what is not proven").join("\n")).not.toContain("cannot be read");
    expect(gone).toMatch(/^[0-9a-f]{7}$/);
  });

  it("onloop1 AC-6: a red end run and the fix run after it are two lines, and the story is done", async () => {
    const dir = await storyRepo();
    const fix: Json = { ...doneWith({ commit: { type: "fix", subject: "mend the sum" } }), writes: { "fix.txt": "x\n", "work.txt": "good\n" } };
    const r = await story(dir, [...task(1), ...task(2), RED, fix, reviewWith(), END]);
    expect(r.code).toBe(0);
    const ids = runIds(dir);
    const done = part(reportOf(dir), "Done, point by point");
    const others = done.filter((l) => l.startsWith("- end run") || l.startsWith("- fix run"));
    expect(others.map((l) => l.split(":")[0])).toEqual([`- end run ${ids[2]}`, `- fix run ${ids[3]}`, `- end run ${ids[4]}`]);
    expect(others[0]).toContain(": stopped with");
    expect(others[1]).toContain(": done;");
    expect(part(reportOf(dir), "To undo").some((l) => l.includes("mend the sum") && l.endsWith(": the fix run"))).toBe(true);
  });

  it("onloop1 AC-6: the stop of the money limit writes the report, and the last two lines stay", async () => {
    const dir = await storyRepo();
    put2(dir, 1);
    const costing = (a: Json, costUsd: number): Json => ({ ...a, costUsd });
    const r = await story(dir, [costing(writesFile(1), 0.5), costing(reviewWith(), 0.5)]);
    expect(r.code).toBe(3);
    expect(r.lines.at(-3)).toBe(`report: ${WF}/story-${PLAN_ID}.report.md`);
    expect(r.lines.at(-2)).toContain("story stop: the story spent $1.00 of its limit $1.00");
    expect(head(reportOf(dir))).toContain("- result: stopped: the story spent $1.00 of its limit $1.00 (computed price, not a bill); no run was started");
  });

  it("onloop1 AC-6: a task by hand, and the runs forgotten by two calls with --from, a commit by hand between", async () => {
    const dir = await storyRepo();
    const byHand = await story(dir, [...task(2), END], { from: "2" });
    expect(byHand.code).toBe(0);
    let text = reportOf(dir);
    expect(lineOf(part(text, "Done, point by point"), "- task 1,")).toMatch(/: done by hand; criteria AC-1$/);
    expect(head(text)).toContain("- tasks: 2 of 2 done, 1 of them by hand");
    expect(part(text, "Warnings and what is not proven")).toContain("- task 1 was done by hand: no run checked it");

    const forgot = await storyRepo();
    await story(forgot, [...task(1), blocked]);
    commitFile(forgot, "hand.txt", "by hand\n");
    const a = await story(forgot, [blocked], { from: "2" });
    expect(a.code).toBe(3);
    const b = await story(forgot, [...task(2), END], { from: "2" });
    expect(b.code).toBe(0);
    expect((stateOf(forgot).forgotten as unknown[]).length).toBe(2);
    text = reportOf(forgot);
    expect(head(text).find((l) => l.startsWith("- story:"))).toContain("2 of them forgotten by --from");
    const undo = part(text, "To undo");
    expect(undo.some((l) => l.includes("`docs: hand.txt`") && l.endsWith(": by hand"))).toBe(true);
  });

  it("onloop1 AC-6: no guarantees are told once per run, and the same warning of two runs is one line", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const [id1, id2] = runIds(dir) as [string, string];
    remake(dir, id1, 60, 1, { guaranteed: false, warnings: ["lint did not run"] });
    remake(dir, id2, 60, 1, { warnings: ["lint did not run"] });
    await story(dir, []);
    const warn = part(reportOf(dir), "Warnings and what is not proven");
    expect(warn).toContain(`- ${id1} had no guarantees`);
    expect(warn.filter((l) => l.includes("lint did not run"))).toEqual([`- warning, ${id1}, ${id2}: \`lint did not run\``]);
  });

  it("onloop1 AC-6: a began that is not in the history of HEAD, and a merge commit in the range: no command for the whole story, and why", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const real = stateOf(dir);
    git(dir, "checkout", "-q", "-b", "side", "HEAD~1");
    const side = commitFile(dir, "side.txt", "side\n");
    git(dir, "checkout", "-q", "feat/x");
    saveState(dir, { ...real, began: side });
    await story(dir, []);
    let undo = part(reportOf(dir), "To undo");
    expect(undo[0]).toBe(`- no command for the whole story: the start commit ${side.slice(0, 7)} is not in the history of HEAD`);
    expect(undo.some((l) => l.endsWith(": task 1")) && undo.some((l) => l.endsWith(": task 2"))).toBe(true);

    saveState(dir, real);
    git(dir, "checkout", "-q", "-b", "other", String(real.began));
    commitFile(dir, "other.txt", "other\n");
    git(dir, "checkout", "-q", "feat/x");
    git(dir, "merge", "-q", "--no-ff", "-m", "merge other", "other");
    await story(dir, [END]);
    undo = part(reportOf(dir), "To undo");
    expect(undo[0]).toMatch(/^- no command for the whole story: the range [0-9a-f]{7}\.\.HEAD has a merge commit$/);
  });

  it("onloop1 AC-6: a title with ## Decisions, <!-- and backticks stays one code span", async () => {
    const title = "A `<!--` ## Decisions ``x``";
    const dir = await storyRepo({ plan: planText(2).replace("change number 1", title) });
    await story(dir, [...task(1), ...task(2), END]);
    const text = reportOf(dir);
    const line = lineOf(part(text, "Done, point by point"), "- task 1,");
    expect(line.startsWith("- task 1, ```")).toBe(true);
    expect(line).toContain(` ${title} \`\`\`: done;`);
    expect(text.split("\n").filter((l) => l === "## Decisions")).toHaveLength(1);
  });

  it("onloop1 AC-6: a warning with line breaks, a control character and backticks is one line and one code span", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const id = runIds(dir)[0]!;
    remake(dir, id, 60, 1, { warnings: ["one\ntwo\r\n## Decisions\u0001 `x` ``y`` `"] });
    await story(dir, []);
    const lines = part(reportOf(dir), "Warnings and what is not proven");
    expect(lines).toContain(`- warning, ${id}: \`\`\` one two  ## Decisions  \`x\` \`\`y\`\` \` \`\`\``);
    expect(reportOf(dir).split("\n").filter((l) => l === "## Decisions")).toHaveLength(1);
  });

  it("onloop1 AC-6: agent-stack stats prints nothing about the report file", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    expect(folders(dir)).toContain(`story-${PLAN_ID}.report.md`);
    const lines: string[] = [];
    await statsCommand({}, { projectDir: dir, out: (l) => lines.push(l) });
    expect(lines.join("\n")).not.toContain(".report.md");
  });
});

/** The story file of the switchboard with a story limit. */
function put2(dir: string, limitUsd: number): void {
  writeFileSync(join(dir, ".agents/switchboard/story.json"), JSON.stringify({ after: ["plan"], atEnd: ["test"], end: "story-end", fix: "task", fixes: 1, limitUsd }));
}

describe("onloop1 AC-13: what cannot be read is told, and a report that is not written changes nothing else", () => {
  it("onloop1 AC-13: a journal with one bad line, and one with only bad lines", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const [id1, id2] = runIds(dir) as [string, string];
    writeFileSync(join(dir, WF, id1, "journal.jsonl"), `${readFileSync(join(dir, WF, id1, "journal.jsonl"), "utf8")}this is not json\n`);
    writeFileSync(join(dir, WF, id2, "journal.jsonl"), "garbage\n[1]\n");
    const again = await story(dir, []);
    expect(again.code).toBe(0);
    const text = reportOf(dir);
    const warn = part(text, "Warnings and what is not proven");
    expect(warn).toContain(`- ${id1}: 1 line of its journal cannot be read`);
    expect(warn).toContain(`- ${id2}: 2 lines of its journal cannot be read`);
    const done = part(text, "Done, point by point");
    expect(lineOf(done, "- task 2,")).toContain("; not known, not known;");
    expect(lineOf(done, "- task 1,")).toContain(": done;");
  });

  it("onloop1 AC-13: a journal that cannot be read at all is told, and the rest of the report stays", async () => {
    const dir = await storyRepo();
    await story(dir, [...task(1), ...task(2), END]);
    const id = runIds(dir)[1]!;
    // A folder in place of the journal: the file is there, and reading it fails.
    rmSync(join(dir, WF, id, "journal.jsonl"));
    mkdirSync(join(dir, WF, id, "journal.jsonl"));
    await story(dir, []);
    const text = reportOf(dir);
    expect(part(text, "Warnings and what is not proven").some((l) => l.startsWith(`- ${id}: its journal cannot be read:`))).toBe(true);
    expect(lineOf(part(text, "Done, point by point"), "- task 1,")).toContain(": done;");
    expect(part(text, "To undo").length).toBeGreaterThan(1);
  });

  it("onloop1 AC-13: a report path that is a folder gives the warning, the same exit code and the same last block", async () => {
    const fine = await storyRepo();
    const a = await story(fine, [...task(1), ...task(2), END]);
    const bad = await storyRepo();
    mkdirSync(join(bad, WF, `story-${PLAN_ID}.report.md`), { recursive: true });
    const b = await story(bad, [...task(1), ...task(2), END]);
    expect(b.code).toBe(a.code);
    const warned = b.lines.filter((l) => l.startsWith("warning: the story report was not written: "));
    expect(warned).toHaveLength(1);
    // The two projects have commits of their own, so the short shas are replaced. Each story measures its own
    // seconds, so the time in a step line and in a total line is replaced by a fixed mark; the rest is compared.
    const rest = (lines: string[]): string[] =>
      lines
        .filter((l) => !l.startsWith("report: ") && !l.startsWith("warning: the story report"))
        .map((l) => l.replace(/\b[0-9a-f]{7}\b/g, "<sha>"))
        .map((l) => (/^\s*step /.test(l) ? l.replace(/\b\d+s$/, "<time>") : l))
        .map((l) => l.replace(/^(\s*total: )\d+s\b/, "$1<time>"))
        .map((l) => l.replace(/^(\s*minutes: )\d+(\.\d+)?$/, "$1<time>"));
    // The mark replaces only the seconds: the step, the role, the result, the role calls and the cost stay.
    expect(rest(["step review#1 code-reviewer ok 12s", "total: 3s, 2 role calls, cost $0.10", "minutes: 0.1"])).toEqual([
      "step review#1 code-reviewer ok <time>",
      "total: <time>, 2 role calls, cost $0.10",
      "minutes: <time>",
    ]);
    // A time in the middle of a step line stays; only the seconds at its end are replaced.
    expect(rest(["step 5s review#1 ok 7s"])).toEqual(["step 5s review#1 ok <time>"]);
    expect(rest(["minutes: 0.1"])).not.toEqual(rest(["cost: 0.1"]));
    expect(rest(["minutes: 1"])).not.toEqual(rest(["tasks: 1"]));
    expect(rest(["step review#1 code-reviewer ok 1s"])).not.toEqual(rest(["step review#1 code-reviewer failed 0s"]));
    expect(rest(["total: 1s, 1 role call, cost $0"])).not.toEqual(rest(["total: 0s, 2 role calls, cost $0"]));
    // The stories print step lines and a total line, so the mark is used on real lines.
    expect(a.lines.some((l) => /^\s*step .* \d+s$/.test(l))).toBe(true);
    expect(a.lines.some((l) => /^\s*total: \d+s, /.test(l))).toBe(true);
    expect(a.lines.some((l) => /^minutes: \d+(\.\d+)?$/.test(l))).toBe(true);
    expect(rest(b.lines)).toEqual(rest(a.lines));
    expect(b.lines.indexOf(warned[0]!)).toBe(b.lines.indexOf("story done") - 1);
    expect(existsSync(join(bad, WF, `story-${PLAN_ID}.report.md`))).toBe(true);
  });
});

describe("onloop1 AC-13: a resume that is refused after its checks leaves no comment line", () => {
  it("onloop1 AC-13: a resume with a comment and --allow-test, whose permission file is broken before resumeWorkflow, is refused and leaves no comment line in the journal", async () => {
    const dir = await oldTestStop();
    const before = journalLines(dir).length;
    const deps = { ...quiet(), callRole: () => Promise.resolve(ok) };
    const options = { allowTest: ["a.test.js"], comment: "this old test must change" };
    const found = await prepareResume({ dir, id: RID, human: {}, tty: true }, options, deps);
    if (found.kind !== "ready") throw new Error(found.reasons.join("; "));
    mkdirSync(join(dir, ".agents/accepted"), { recursive: true });
    writeFileSync(join(dir, `.agents/accepted/${RID}.tests.json`), "{ not json");
    const job = { ...jobOfState(dir, found.plan.state), journal: journalOf(dir), stateFile: stateFileOf(dir) };
    const answer = await resumeWorkflow(job, deps, found.plan);
    expect(answer.kind).toBe("refused");
    expect(answer.kind === "refused" && answer.reasons.join("\n")).toContain("permission file");
    const lines = journalLines(dir);
    expect(lines.some((l) => l.type === "comment")).toBe(false);
    expect(lines).toHaveLength(before);
  });
});
