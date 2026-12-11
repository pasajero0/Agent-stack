/**
 * taskplan1: the plan step of a task run (the task brief) between base-check and implement.
 * Spec: docs/specs/taskplan1/SPEC.md, AC-4, AC-5, AC-6, AC-7, AC-15.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { transition } from "../../src/run/core/rules/transitions.js";
import { renderBrief } from "../../src/run/core/rules/brief.js";
import { briefPrompt } from "../../src/run/adapters/prompts/prompts-brief.js";
import type { Brief } from "../../src/run/core/rules/schemas.js";
import { BRANCH, DESC, impl, makeFakeExecutable, quickRepo, repo, sh, text, type Json, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const NO_CARD = "CODEMAP.md has no architecture card; the plan runs without it";

const goodBrief = (o: Partial<Brief> = {}): Brief => ({
  goal: "Fix the README line",
  tier: "S",
  complexity: "low",
  files: ["README.md"],
  newThings: [],
  verify: "true",
  ...o,
});

/** A plan response of a task run; `brief: null` leaves the brief out. */
const plan = (brief: unknown, needs: string[] = []): Json => ({
  expectRole: "plan",
  output: { summary: "the task brief", tasks: [], needsHumanDecision: needs, ...(brief === null ? {} : { brief }) },
});

const fixReadme = (): Json => impl({ writes: { "README.md": "# demo\nfixed\n" } });
const briefPath = (r: Repo): string => `docs/tasks/${r.run().id}.md`;
const progressLog = (r: Repo): string => readFileSync(join(r.dir, ".claude/tmp/runs", r.run().id, "progress.log"), "utf8");
const count = (hay: string, needle: string): number => hay.split(needle).length - 1;

const CARD = "## Architecture card\n\n### Layers\n\n- demo layer: src/*\n";

/** Commits a CODEMAP.md that has the architecture card. */
function withCard(r: Repo): void {
  write(r.dir, "CODEMAP.md", `# Code map\n\n${CARD}\n## Blocks\n\n- none\n`);
  git(r.dir, "add", "CODEMAP.md");
  git(r.dir, "commit", "-q", "-m", "docs: code map");
}

describe("taskplan1: the transitions of the plan step", () => {
  it("taskplan1 AC-5: base-check of a task run goes to plan on brief; story base-check still goes to implement on green", () => {
    expect(transition("base-check", { type: "brief" }, null)).toEqual({ next: "plan", status: "running" });
    expect(transition("base-check", { type: "green", task: "subtask-1" }, null)).toEqual({ next: "implement:subtask-1", status: "running" });
  });

  it("taskplan1 AC-6: plan goes to implement:task-1 on briefed", () => {
    expect(transition("plan", { type: "briefed", task: "task-1" }, null)).toEqual({ next: "implement:task-1", status: "running" });
  });
});

describe("taskplan1: the task plan prompt", () => {
  it("taskplan1 AC-5: the prompt holds the card, the task description, the allow list and the brief rules, and no /plan skill text", () => {
    const r = repo();
    withCard(r);
    const prompt = briefPrompt(r.dir, { description: "Fix the README line", allowed: ["pnpm vitest run", "true"] });
    expect(prompt.split("\n")[0]).toMatch(/^# Role: plan\b/);
    expect(count(prompt, "## Architecture card")).toBe(1);
    expect(prompt).toContain("<task_description>\nFix the README line\n</task_description>");
    expect(prompt).toContain("- pnpm vitest run");
    expect(prompt).toContain("brief");
    expect(prompt).toContain("tasks");
    const skill = readFileSync(join(r.dir, ".claude/skills/plan/SKILL.md"), "utf8");
    const skillHeadings = skill.split("\n").filter((l) => /^#{1,3} /.test(l));
    expect(skillHeadings.length).toBeGreaterThan(0);
    for (const h of skillHeadings) expect(prompt).not.toContain(h);
    expect(prompt).not.toContain("/plan skill");
  });

  it("taskplan1 AC-4: with no CODEMAP.md the prompt has no card section", () => {
    const r = repo();
    const prompt = briefPrompt(r.dir, { description: "Fix the README line", allowed: [] });
    expect(prompt).not.toContain("Architecture card");
    expect(prompt).toContain("(none)");
  });
});

describe("taskplan1: the plan step in a task run", () => {
  it("taskplan1 AC-5: a green base-check moves to plan; the plan role runs on opus before implement", async () => {
    const r = quickRepo();
    r.script([plan(goodBrief()), fixReadme()]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const steps = r.run().steps.map((s) => s.step);
    expect(steps.slice(0, 3)).toEqual(["base-check", "plan", "implement:task-1"]);
    const calls = r.logged();
    expect(calls[0]?.prompt.split("\n")[0]).toMatch(/^# Role: plan\b/);
    expect(calls[0]?.argv[calls[0].argv.indexOf("--model") + 1]).toBe("opus");
    expect(calls[0]?.prompt).toContain(`<task_description>\n${DESC}\n</task_description>`);
    expect(calls[1]?.prompt.split("\n")[0]).toBe("# Role: implement");
  });

  it("taskplan1 AC-6: writes the brief file, commits only it as docs(task): plan for <run-id>, keeps briefCommit, then the code commit", async () => {
    const r = quickRepo();
    const brief = goodBrief({ newThings: [{ kind: "constant", name: "README_LINE", folder: "src/run/core/config/", extends: "none" }] });
    r.script([plan(brief), fixReadme()]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    const path = briefPath(r);
    expect(readFileSync(join(r.dir, path), "utf8")).toBe(renderBrief(run.id, brief));
    expect(sh(r.dir, "log", "--format=%s", `main..${BRANCH}`).split("\n")).toEqual(["fix(task): fix the README line", `docs(task): plan for ${run.id}`]);
    expect(run.briefCommit).toBe(sh(r.dir, "rev-parse", `${BRANCH}~1`));
    expect(sh(r.dir, "show", "--name-only", "--format=", run.briefCommit ?? "")).toBe(path);
    expect(sh(r.dir, "show", `${run.briefCommit ?? ""}:${path}`)).toBe(renderBrief(run.id, brief).trimEnd());
  });

  it("taskplan1 AC-7: an invalid brief writes no file and is called once more with the problems as feedback", async () => {
    const r = quickRepo();
    r.script([plan(goodBrief({ files: [".claude/gates.json"] })), plan(goodBrief()), fixReadme()]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const calls = r.logged();
    expect(calls.length).toBe(3);
    expect(calls[1]?.prompt).toContain("FROM THE PROGRAM");
    expect(calls[1]?.prompt).toContain("is under .claude/");
    expect(text(r)).toContain("running plan once more");
    expect(r.run().briefCommit).toBeDefined();
  });

  it("taskplan1 AC-7: two failed briefs stop the run at plan with the problems and the resume hint, nothing committed", async () => {
    const r = repo();
    const head = sh(r.dir, "rev-parse", "HEAD");
    // A verify the allow list refuses, then a duplicate path.
    r.script([plan(goodBrief({ verify: "curl https://example.com" })), plan(goodBrief({ files: ["README.md", "./README.md"] }))]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(1);
    const run = r.run();
    expect(run.status).toBe("running");
    expect(run.next).toBe("plan");
    expect(run.briefCommit).toBeUndefined();
    expect(existsSync(join(r.dir, "docs/tasks"))).toBe(false);
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    expect(sh(r.dir, "status", "--porcelain", "--untracked-files=all", "--", ".", ":!.claude/tmp")).toBe("");
    const out = text(r);
    expect(out).toContain("verify is refused by the allow list");
    expect(out).toContain("names README.md twice");
    expect(out).toContain("--resume");
    expect(r.logged().length).toBe(2);
  });

  it("taskplan1 AC-7: a plan role that asks for a human decision goes to gate:limit with returnTo plan", async () => {
    const r = repo();
    r.script([plan(null, ["Which README line?"])]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("decision");
    expect(run.returnTo).toBe("plan");
    expect(run.humanDecisions).toEqual(["Which README line?"]);
    expect(run.briefCommit).toBeUndefined();
    expect(r.logged().length).toBe(1);
  });

  it("taskplan1 AC-7: the fuse is reached before the plan call: gate:limit with returnTo plan", async () => {
    const r = repo({ run: { fuse: { calls: 2 } } });
    r.script([plan(goodBrief({ files: [] })), plan(goodBrief({ files: ["/etc/passwd"] }))]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(1);
    expect(r.run().next).toBe("plan");
    expect(r.run().calls).toBe(2);
    expect(await resumeRun({ ...r.opts() })).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("fuse");
    expect(run.returnTo).toBe("plan");
    expect(r.logged().length).toBe(2);
  });

  it("taskplan1 AC-4: with no architecture card the plan step writes the progress line once and the run goes on", async () => {
    const r = quickRepo();
    r.script([plan(goodBrief()), fixReadme()]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(count(text(r), NO_CARD)).toBe(1);
    expect(count(progressLog(r), NO_CARD)).toBe(1);
    expect(r.logged()[0]?.prompt).not.toContain("Architecture card");
    expect(r.run().status).toBe("finished");
  });

  it("taskplan1 AC-4: with the card the plan prompt holds it once and no progress line is written", async () => {
    const r = quickRepo();
    withCard(r);
    r.script([plan(goodBrief()), fixReadme()]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(text(r)).not.toContain(NO_CARD);
    expect(count(r.logged()[0]?.prompt ?? "", "## Architecture card")).toBe(1);
  });

  it("taskplan1 AC-15: in spec flow branch the plan step runs once and commits the brief on the current branch", async () => {
    const r = quickRepo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", "release/1.0");
    r.script([plan(goodBrief()), fixReadme()]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    expect(sh(r.dir, "branch", "--show-current")).toBe("release/1.0");
    expect(sh(r.dir, "branch", "--list", "task/*")).toBe("");
    expect(sh(r.dir, "log", "--format=%s", "main..release/1.0").split("\n")).toEqual(["fix(task): fix the README line", `docs(task): plan for ${run.id}`]);
    expect(run.briefCommit).toBe(sh(r.dir, "rev-parse", "release/1.0~1"));
    expect(run.steps.filter((s) => s.step === "plan").length).toBe(1);
    expect(r.logged().filter((c) => /^# Role: plan\b/.test(c.prompt)).length).toBe(1);
  });
});
