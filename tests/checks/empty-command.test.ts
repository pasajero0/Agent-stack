/** Brief 15: an empty command refuses the start; code that no check saw ends as done with guaranteed false. */
import { afterEach, describe, expect, it } from "vitest";
import { ROLES, board, cleanProjects, copy, WORKFLOWS, project } from "../runner/fixtures.js";
import { GATES, pipelines, play, put, repo, writes, type Play } from "../runner/cycle-fixtures.js";

afterEach(cleanProjects);

const gatesWith = (commands: Record<string, unknown>): Record<string, unknown> => ({ ...GATES, commands: { ...(GATES["commands"] as object), ...commands } });

const EMPTY_FORMS: [string, unknown][] = [
  ["empty text", ""],
  ["spaces", "   "],
  ["empty list", []],
  ["list of empty texts", ["", "  "]],
];

const LINE = 'step "checks" has run "test", but commands.test in gates.json is empty; write the command, or remove "test" from the step';

describe("an empty command is a mistake of the switchboard", () => {
  it.each(EMPTY_FORMS)("%s", async (_name, value) => {
    const p = copy(WORKFLOWS);
    const r = await board(project({ pipelines: p, gates: { commands: { test: value, lint: "x", related: "x", generate: ["x"] } } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain(`pipelines.json: task-cycle.steps[2]: ${LINE}`);
  });

  it("a command with a text passes, also in a list with an empty text", async () => {
    const p = copy(WORKFLOWS);
    const r = await board(project({ pipelines: p, gates: { commands: { test: ["", "x"], lint: "x", related: "x", generate: ["x"] } } }));
    expect(r.code).toBe(0);
  });

  it("an empty command that no step runs is not a mistake", async () => {
    const r = await board(project({ gates: { commands: { test: "x", lint: "x", related: "x", generate: ["x"], spare: "" } } }));
    expect(r.code).toBe(0);
  });
});

describe("task-cycle refuses an empty command and calls no role", () => {
  it.each(EMPTY_FORMS)("%s", async (_name, value) => {
    const dir = repo({ gates: gatesWith({ test: value }) });
    const { answer, calls } = await play(dir, { implementer: [writes(dir)] });
    expect(calls).toEqual([]);
    expect(answer.kind).toBe("refused");
    if (answer.kind !== "refused") throw new Error("not refused");
    expect(answer.reasons.join("\n")).toContain(LINE);
  });

  it("a command with a text starts", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
  });
});

describe("a step with only task-verify needs a verify", () => {
  const ONLY = [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "commit" }];

  it("no verify: refused, no role called, the text says what to do", async () => {
    const dir = repo({ pipelines: pipelines(ONLY) });
    const { answer, calls } = await play(dir, { implementer: [writes(dir)] }, { task: { verify: "" } });
    expect(calls).toEqual([]);
    if (answer.kind !== "refused") throw new Error("not refused");
    const text = answer.reasons.join("\n");
    expect(text).toContain('step "checks"');
    expect(text).toContain("only the command of the task");
    expect(text).toContain('--verify "<command>"');
  });

  it("spaces are no verify", async () => {
    const dir = repo({ pipelines: pipelines(ONLY) });
    const { answer } = await play(dir, { implementer: [writes(dir)] }, { task: { verify: "  " } });
    expect(answer.kind).toBe("refused");
  });

  it("with a verify it runs", async () => {
    const dir = repo({ pipelines: pipelines(ONLY) });
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
  });

  it("only the pipeline of the job counts", async () => {
    const dir = repo({ pipelines: { ...pipelines(), other: { steps: ONLY } } });
    const mine = await play(dir, { implementer: [writes(dir)] }, { task: { verify: "" } });
    expect(mine.answer.kind).not.toBe("refused");
    const other = await play(repo({ pipelines: { ...pipelines(), other: { steps: ONLY } } }), {}, { task: { verify: "" }, pipeline: "other" });
    expect(other.answer.kind).toBe("refused");
  });
});

const NO_FILE = [{ step: "code", role: "implementer" }, { step: "checks", run: ["related"] }, { step: "commit" }];
const WARNING = "no check ran after the code was written: this run has no guarantees";

async function ended(steps: unknown[], dir = repo({ pipelines: pipelines(steps as never) }), plays: Play[] = [writes(dir)]) {
  const { answer } = await play(dir, { implementer: plays });
  if (answer.kind !== "done") throw new Error(`not done: ${JSON.stringify(answer)}`);
  return answer;
}

describe("code that no check saw has no guarantees", () => {
  it("{files} with no file beside a check that ran: green and guaranteed", async () => {
    const answer = await ended([{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "related"] }, { step: "commit" }]);
    expect(answer.guaranteed).toBe(true);
    expect(answer.warnings).not.toContain(WARNING);
    const related = answer.steps.find((s) => s.step === "checks")?.commands?.find((c) => c.name === "related");
    expect(related?.exit).toBeNull();
  });

  it.each([
    ["the only check found no file", NO_FILE],
    ["no check at all", [{ step: "code", role: "implementer" }, { step: "commit" }]],
    ["only generate", [{ step: "code", role: "implementer" }, { step: "generate", run: ["generate"] }, { step: "commit" }]],
  ])("%s: done, a commit, guaranteed false, the warning", async (_name, steps) => {
    const answer = await ended(steps);
    expect(answer.commit).not.toBeNull();
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings).toContain(WARNING);
  });

  it("only documentation changed and no check: guaranteed", async () => {
    const dir = repo({ pipelines: pipelines([{ step: "code", role: "implementer" }, { step: "commit" }]) });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ ...ROLES, implementer: { ...ROLES["implementer"], writes: ["code", "docs"] } }));
    const answer = await ended([], dir, [
      () => {
        put(dir, "notes.md", "a note\n");
        return { kind: "ok", commit: { type: "docs", subject: "note" } };
      },
    ]);
    expect(answer.guaranteed).toBe(true);
    expect(answer.warnings).not.toContain(WARNING);
  });

  it("a check of attempt 1 does not count when the writer wrote again after it", async () => {
    const steps = [
      { step: "code", role: "implementer" },
      { step: "checks", run: ["test"] },
      { step: "fix", role: "implementer" },
      { step: "review", role: "code-reviewer", onRed: "fix" },
      { step: "commit" },
    ];
    const dir = repo({ pipelines: pipelines(steps) });
    const { answer } = await play(dir, { implementer: [writes(dir), writes(dir, "good again\n")], "code-reviewer": [() => ({ kind: "red", reason: "again" })] });
    if (answer.kind !== "done") throw new Error(`not done: ${JSON.stringify(answer)}`);
    expect(answer.steps.filter((s) => s.step === "checks")).toHaveLength(1);
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings).toContain(WARNING);
  });
});

describe("the look at the guard stays on in a pipeline with no checks", () => {
  it("the guard goes off during the run: the run still stops", async () => {
    const dir = repo({ pipelines: pipelines([{ step: "code", role: "implementer" }, { step: "commit" }]) });
    const off = writes(dir, "good\n", { kind: "ok" }, () => put(dir, ".claude/settings.local.json", '{"disableAllHooks": true}'));
    const { answer } = await play(dir, { implementer: [off] });
    if (answer.kind !== "stop") throw new Error(`no stop: ${answer.kind}`);
    expect(answer.name).toBe("blocked");
    expect(answer.reason).toContain("disableAllHooks is true in .claude/settings.local.json");
  });
});

describe("what comes after the check", () => {
  const code = { step: "code", role: "implementer" };
  const checks = { step: "checks", run: ["test"] };
  const gen = { step: "generate", run: ["generate"] };

  it("a role that writes only documentation after the check keeps the guarantee", async () => {
    const dir = repo({ pipelines: pipelines([code, checks, { step: "docs", role: "documenter" }, { step: "commit" }]) });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ ...ROLES, documenter: { agent: "claude-code", model: "sonnet", writes: ["docs"] } }));
    const doc: Play = () => {
      put(dir, "README.md", "docs\n");
      return { kind: "ok" };
    };
    const { answer } = await play(dir, { implementer: [writes(dir)], documenter: [doc] });
    if (answer.kind !== "done") throw new Error(`not done: ${JSON.stringify(answer)}`);
    expect(answer.guaranteed).toBe(true);
    expect(answer.warnings).not.toContain(WARNING);
  });

  it("a role that writes new tests after the check removes the guarantee", async () => {
    const dir = repo({ pipelines: pipelines([code, checks, { step: "more-tests", role: "tester" }, { step: "commit" }]) });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ ...ROLES, tester: { agent: "claude-code", model: "sonnet", writes: ["new-tests"] } }));
    const more: Play = () => {
      put(dir, "more.test.ts", "// a new test\n");
      return { kind: "ok" };
    };
    const { answer } = await play(dir, { implementer: [writes(dir)], tester: [more] });
    if (answer.kind !== "done") throw new Error(`not done: ${JSON.stringify(answer)}`);
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings).toContain(WARNING);
  });

  it("generate after the check removes the guarantee", async () => {
    const answer = await ended([code, checks, gen, { step: "commit" }]);
    expect(answer.guaranteed).toBe(false);
    expect(answer.warnings).toContain(WARNING);
  });

  it("generate before the check keeps it", async () => {
    const answer = await ended([code, gen, checks, { step: "commit" }]);
    expect(answer.guaranteed).toBe(true);
    expect(answer.warnings).not.toContain(WARNING);
  });

  it("a generate that did not run changes nothing", async () => {
    const dir = repo({ pipelines: pipelines([code, checks, gen, { step: "commit" }]), gates: gatesWith({ generate: ["sh mark.sh {files}"] }) });
    const answer = await ended([], dir);
    const ran = answer.steps.find((s) => s.step === "generate")?.commands?.[0];
    expect(ran?.exit).toBeNull();
    expect(answer.guaranteed).toBe(true);
  });
});
