import { readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanProjects, type Json } from "../runner/fixtures.js";
import { cleanFakes, cycle, doneWith, reviewWith, roleRepo, trackClaude } from "../runner/role-fixtures.js";
import { git } from "../runner/cycle-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const steps = (journal: Json[]): Json[] => journal.filter((l) => l.type === "step");

describe("journal: one JSON line per step (group 8)", () => {
  it("8: a run to a commit has a line per step and a last line with the answer", async () => {
    const dir = roleRepo();
    const { answer, journal, journalFile } = await cycle(dir, [doneWith(), reviewWith()]);
    expect(answer.kind).toBe("done");
    expect(steps(journal).map((l) => `${l.step}#${l.attempt} ${l.outcome}`)).toEqual(["code#1 ok", "checks#1 ok", "review#1 ok", "commit#1 ok"]);
    expect(journal.at(-1)).toMatchObject({ type: "answer", kind: "done", commit: git(dir, "rev-parse", "HEAD") });
    expect(journalFile).toContain(".claude/tmp/workflow-runs/r-20261215-120000/journal.jsonl");
  });

  it("8: a line of a role step holds the role, agent, model, effort, seconds, turns and cost", async () => {
    const dir = roleRepo();
    const { journal } = await cycle(dir, [{ ...doneWith(), costUsd: 0.5 }, reviewWith()]);
    expect(steps(journal)[0]).toMatchObject({
      task: "t1",
      workflow: "task",
      step: "code",
      attempt: 1,
      role: "implementer",
      agent: "claude-code",
      model: "sonnet",
      effort: "medium",
      turns: 3,
      cost: 0.5,
      outcome: "ok",
      reason: null,
      commit: null,
    });
    expect(typeof steps(journal)[0]!.seconds).toBe("number");
    expect(typeof steps(journal)[0]!.time).toBe("string");
  });

  it("8: a line of a command step holds the commands with their exit codes; the commit line holds the commit", async () => {
    const dir = roleRepo();
    const { journal } = await cycle(dir, [doneWith(), reviewWith()]);
    const [, checks, , commit] = steps(journal);
    expect(checks).toMatchObject({ role: null, model: null, cost: null, commands: [{ name: "test", exit: 0 }, { name: "task-verify", exit: 0 }] });
    expect(commit!.commit).toBe(git(dir, "rev-parse", "HEAD"));
  });

  it("8: the cost is null when the call does not give it", async () => {
    const dir = roleRepo();
    const noCost = doneWith();
    const { journal } = await cycle(dir, [{ ...noCost, stdout: { type: "result", subtype: "success", is_error: false, num_turns: 2, structured_output: (noCost.output as Json) } }, reviewWith()]);
    expect(steps(journal)[0]!.cost).toBeNull();
  });

  it("8: the warnings of a reader are in the line of its step", async () => {
    const dir = roleRepo();
    const findings = [{ severity: "warning", text: "a name is vague", file: "b.ts" }];
    const { journal } = await cycle(dir, [doneWith(), reviewWith({ findings })]);
    expect(steps(journal)[2]!.warnings).toEqual([expect.stringContaining("a name is vague")]);
  });

  it("8: a stop has the lines of the steps before it and an answer line with the name, questions and reason", async () => {
    const dir = roleRepo();
    const bad = reviewWith({ findings: [{ severity: "critical", text: "wrong" }] });
    const { answer, journal } = await cycle(dir, [doneWith(), bad, doneWith(), bad]);
    expect(answer).toMatchObject({ kind: "stop", name: "attempts-used" });
    expect(steps(journal)).toHaveLength(6);
    expect(steps(journal)[2]).toMatchObject({ step: "review", outcome: "red", reason: expect.stringContaining("wrong") });
    expect(journal.at(-1)).toMatchObject({ type: "answer", kind: "stop", name: "attempts-used", questions: [], reason: expect.stringContaining("wrong") });
  });

  it("8: a role that cannot answer stops as blocked, and the line says why", async () => {
    const dir = roleRepo();
    const bad = { stdout: "no json" };
    const { answer, journal } = await cycle(dir, [bad, bad]);
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(steps(journal)).toEqual([expect.objectContaining({ step: "code", outcome: "blocked", reason: expect.stringContaining("no answer") })]);
  });

  it("8: an abort leaves the line of the step and an answer line", async () => {
    const dir = roleRepo();
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 700);
    const { answer, journal } = await cycle(dir, [{ ...doneWith(), sleepMs: 8000 }], { signal: ctl.signal });
    expect(answer.kind).toBe("aborted");
    expect(steps(journal)).toEqual([expect.objectContaining({ step: "code", outcome: "aborted" })]);
    expect(journal.at(-1)).toMatchObject({ type: "answer", kind: "aborted" });
  });

  it("8: a refusal writes no journal: nothing ran, and the folder is as it was", async () => {
    const dir = roleRepo({ agents: ["implementer"] });
    const { answer, journal } = await cycle(dir, [doneWith()]);
    expect(answer.kind).toBe("refused");
    expect(journal).toEqual([]);
  });

  it("8: the raw records of the calls are in calls/ of the same folder", async () => {
    const dir = roleRepo();
    await cycle(dir, [doneWith(), reviewWith()]);
    expect(readdirSync(`${dir}/.claude/tmp/workflow-runs/r-20261215-120000/calls`).sort()).toEqual(["1-implement.json", "2-review.json"]);
  });

  it("8: no journal file is written when the job names none", async () => {
    const dir = roleRepo();
    const { journal } = await cycle(dir, [doneWith(), reviewWith()], { journal: false });
    expect(journal).toEqual([]);
  });

  it("8: the journal folder is not a change when git does not ignore .claude: the reader is not blamed, the tree after is clean", async () => {
    const dir = roleRepo();
    trackClaude(dir);
    const { answer } = await cycle(dir, [doneWith(), reviewWith()]);
    expect(answer).toMatchObject({ kind: "done", warnings: [] });
    expect(git(dir, "status", "--porcelain", "--", ".", ":(exclude).claude/tmp")).toBe("");
    expect(git(dir, "show", "--name-only", "--format=", "HEAD")).toBe("work.txt");
  });
});
