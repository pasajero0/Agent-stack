import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { taskCycleCommand } from "../../src/commands/task-cycle.js";
import { totalText } from "../../src/line/task-cycle/journal.js";
import { taskCycle } from "../../src/line/task-cycle/cycle.js";
import type { CallInfo, StepLine } from "../../src/line/task-cycle/types.js";
import { copy, cleanProjects, ROLES, type Json } from "./fixtures.js";
import { cleanFakes, cycle, deps, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";
import { play, put, quiet } from "./cycle-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const RUN = ".claude/tmp/line-runs/r-20261215-120000";
const steps = (journal: Json[]): Json[] => journal.filter((l) => l.type === "step");
const traceOf = (dir: string): Json[] => readFileSync(join(dir, RUN, "trace.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);

const tool = (name: string, input: Json = {}): Json => ({ name, input });
const withSkill = (): Json => {
  const roles = copy(ROLES);
  roles.implementer.skills = ["tdd"];
  return roles;
};

describe("trace: the tool lines of a call (point 1)", () => {
  it("each tool line of a role is one JSON line of trace.jsonl, with time, step, attempt, role, call and the line", async () => {
    const dir = roleRepo();
    const code = { ...doneWith(), tools: [tool("Read", { file_path: "a.ts" }), tool("Bash", { command: "ls" })] };
    await cycle(dir, [code, { ...reviewWith(), tools: [tool("Grep", { pattern: "x" })] }]);
    const trace = traceOf(dir);
    expect(trace).toHaveLength(3);
    expect(trace[0]).toMatchObject({ step: "code", attempt: 1, role: "implementer", call: 1, tool: "Read", target: "a.ts" });
    expect(typeof trace[0]!.time).toBe("string");
    expect(trace[1]).toMatchObject({ tool: "Bash", target: "ls" });
    expect(trace[2]).toMatchObject({ step: "review", role: "code-reviewer", call: 1, tool: "Grep", target: "x" });
  });

  it("the second call of a step has call 2", async () => {
    const dir = roleRepo();
    const bad = { stdout: { type: "result", subtype: "success", is_error: false, num_turns: 1, structured_output: { nope: 1 } }, tools: [tool("Read")] };
    await cycle(dir, [bad, { ...doneWith(), tools: [tool("Edit", { file_path: "w" })] }, reviewWith()]);
    expect(traceOf(dir).map((l) => `${l.call}/${l.callNo} ${l.tool} ${l.target}`)).toEqual(["1/1 Read ", "2/2 Edit w"]);
  });

  it("a trace line holds the tool name, the target and the number of the call record, not the display line", async () => {
    const dir = roleRepo();
    await cycle(dir, [{ ...doneWith(), tools: [tool("Read", { file_path: "a.ts" }), tool("Skill")] }, { ...reviewWith(), tools: [tool("Grep", { pattern: "x" })] }]);
    const trace = traceOf(dir);
    expect(trace[0]).toMatchObject({ tool: "Read", target: "a.ts", call: 1, callNo: 1 });
    expect(trace[1]).toMatchObject({ tool: "Skill", target: "" });
    expect(trace[2]).toMatchObject({ tool: "Grep", target: "x", step: "review", call: 1, callNo: 2 });
    expect(trace[0]).not.toHaveProperty("line");
  });

  it("a trace that cannot be written is one note in the journal for the whole run, not an error", async () => {
    const dir = roleRepo();
    mkdirSync(join(dir, RUN, "trace.jsonl"), { recursive: true });
    const tools = [tool("Read"), tool("Read")];
    const { answer, journal } = await cycle(dir, [{ ...doneWith(), tools }, { ...reviewWith(), tools }]);
    expect(answer.kind).toBe("done");
    const notes = steps(journal).flatMap((l) => l.warnings as string[]).filter((w) => w.includes("trace could not be written"));
    expect(notes).toHaveLength(1);
  });
});

describe("trace: tools, skills, denials and tokens in the journal line (points 2 to 4)", () => {
  it("tools counts the calls by tool name, over the calls of the step", async () => {
    const dir = roleRepo();
    const code = { ...doneWith(), tools: [tool("Read"), tool("Read"), tool("Edit"), tool("Skill")] };
    const { journal } = await cycle(dir, [code, reviewWith()]);
    expect(steps(journal)[0]).toMatchObject({ tools: { Read: 2, Edit: 1, Skill: 1 }, skillCalls: 1 });
    expect(steps(journal)[2]).toMatchObject({ tools: {}, skillCalls: 0 });
  });

  it("denials is the number of refused tool calls; tokens are summed from the call record", async () => {
    const dir = roleRepo();
    const usage = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 40 };
    const denials = [{ tool_name: "Bash", tool_input: { command: "x" } }, { tool_name: "Bash", tool_input: { command: "y" } }];
    const { journal } = await cycle(dir, [{ ...doneWith(), usage, denials }, reviewWith()]);
    expect(steps(journal)[0]).toMatchObject({ denials: 2, tokens: { input: 10, output: 20, cacheRead: 30, cacheWrite: 40 } });
    expect(steps(journal)[2]).toMatchObject({ denials: 0, tokens: null });
  });

  it("a usage record with a missing or non-numeric field gives null tokens, not zeros", async () => {
    const dir = roleRepo();
    const partial = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 30 };
    const { journal } = await cycle(dir, [{ ...doneWith(), usage: partial }, { ...reviewWith(), usage: { input_tokens: 1, output_tokens: "2", cache_read_input_tokens: 3, cache_creation_input_tokens: 4 } }]);
    expect(steps(journal)[0]!.tokens).toBeNull();
    expect(steps(journal)[2]!.tokens).toBeNull();
  });

  it("two calls in a step: tools and tokens are the sums; denials are null when the first call did not end ok", async () => {
    const dir = roleRepo();
    const u1 = { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 };
    const u2 = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 40 };
    const turns = { stdout: { type: "result", subtype: "error_max_turns", is_error: true, num_turns: 60, usage: u1, permission_denials: [{ tool_name: "Bash", tool_input: {} }] }, tools: [tool("Read")] };
    const { journal } = await cycle(dir, [turns, { ...doneWith(), usage: u2, denials: [{ tool_name: "Bash", tool_input: {} }], tools: [tool("Read"), tool("Edit")] }, reviewWith()]);
    expect(steps(journal)[0]).toMatchObject({ calls: 2, tools: { Read: 2, Edit: 1 }, denials: null, tokens: { input: 11, output: 22, cacheRead: 33, cacheWrite: 44 } });
  });

  it("two calls in a step: when the second call has no usage, the tokens are null", async () => {
    const dir = roleRepo();
    const u1 = { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 };
    const turns = { stdout: { type: "result", subtype: "error_max_turns", is_error: true, num_turns: 60, usage: u1 } };
    const { journal } = await cycle(dir, [turns, doneWith(), reviewWith()]);
    expect(steps(journal)[0]).toMatchObject({ calls: 2, tokens: null });
  });

  it("a killed call has unknown turns, not 0", async () => {
    const dir = roleRepo();
    const f = fake([{ ...doneWith(), sleepMs: 8000 }]);
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 500);
    const journalFile = join(dir, RUN, "journal.jsonl");
    await taskCycle({ projectDir: dir, pipeline: "task-cycle", task: { id: "t1", text: "x", verify: "" }, journal: journalFile, signal: ctl.signal }, deps(dir, f.env));
    const line = steps(readFileSync(journalFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json))[0]!;
    expect(line).toMatchObject({ outcome: "aborted", turns: null, cost: null });
  });

  it("a step with no role has null in all of them", async () => {
    const dir = roleRepo();
    const { journal } = await cycle(dir, [doneWith(), reviewWith()]);
    expect(steps(journal)[1]).toMatchObject({ tools: null, skillCalls: null, denials: null, tokens: null });
  });
});

describe("trace: a skill that is named and not used (point 3)", () => {
  it("fewer Skill calls than skills is a warning of the step and of the answer; the run goes on", async () => {
    const dir = roleRepo({ roles: withSkill(), skills: ["tdd"] });
    const { answer, journal } = await cycle(dir, [doneWith(), reviewWith()]);
    const note = 'the role "implementer" must use 1 skill (tdd) but called 0';
    expect(answer.kind).toBe("done");
    expect(steps(journal)[0]!.warnings).toContain(note);
    expect((answer as { warnings: string[] }).warnings).toContain(note);
  });

  it("no warning when the role called the Skill tool", async () => {
    const dir = roleRepo({ roles: withSkill(), skills: ["tdd"] });
    const { answer } = await cycle(dir, [{ ...doneWith(), tools: [tool("Skill")] }, reviewWith()]);
    expect((answer as { warnings: string[] }).warnings.filter((w) => w.includes("must use"))).toEqual([]);
  });

  it("no warning when the call gave no usable answer", async () => {
    const dir = roleRepo({ roles: withSkill(), skills: ["tdd"] });
    const bad = { stdout: { type: "result", subtype: "success", is_error: false, num_turns: 1, structured_output: { nope: 1 } } };
    const { journal } = await cycle(dir, [bad, bad]);
    expect(steps(journal)[0]!.outcome).toBe("blocked");
    expect(steps(journal)[0]!.warnings.filter((w: string) => w.includes("must use"))).toEqual([]);
  });
});

describe("trace: the last output line (point 5)", () => {
  async function run(dir: string, responses: unknown[]): Promise<string[]> {
    const f = fake(responses);
    const lines: string[] = [];
    await taskCycleCommand("Write the work file", { verify: "grep -q good work.txt" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    return lines;
  }

  it("one line with the seconds, the cost and the number of role calls", async () => {
    const dir = roleRepo();
    const lines = await run(dir, [{ ...doneWith(), costUsd: 0.5 }, { ...reviewWith(), costUsd: 0.25 }]);
    expect(lines.filter((l) => l.startsWith("total:"))).toEqual([expect.stringMatching(/^total: \d+s, 2 role calls, cost \$0\.75$/)]);
  });

  it("a cost that is not known for some call is said in words", async () => {
    const dir = roleRepo();
    const noCost = { type: "result", subtype: "success", is_error: false, num_turns: 2, structured_output: reviewWith().output };
    const lines = await run(dir, [{ ...doneWith(), costUsd: 0.5 }, { stdout: noCost }]);
    expect(lines.find((l) => l.startsWith("total:"))).toMatch(/^total: \d+s, 2 role calls, cost not known for some calls$/);
  });

  const stepLine = (over: Partial<StepLine>): StepLine =>
    ({ type: "step", seconds: 3, role: null, calls: null, cost: null, ...over }) as StepLine;

  it("a role step that threw has a role and no calls: the calls are 'at least', the cost is not known", () => {
    const lines = [stepLine({ role: "implementer", calls: 1, cost: 0.5 }), stepLine({ role: "code-reviewer", calls: null, cost: null })];
    expect(totalText(lines)).toBe("total: 6s, at least 1 role call, cost not known for some calls");
  });
});

describe("trace: the warnings of a stop and of an abort (fix round, point 3)", () => {
  const redReview = reviewWith({ findings: [{ severity: "critical", text: "wrong" }] });
  const note = 'the role "implementer" must use 1 skill (tdd) but called 0';

  it("a stop carries the warnings of the run: in the answer, in the journal answer line, and once in the output", async () => {
    const dir = roleRepo({ roles: withSkill(), skills: ["tdd"] });
    const f = fake([doneWith(), redReview, doneWith(), redReview]);
    const lines: string[] = [];
    const code = await taskCycleCommand("Write the work file", { verify: "grep -q good work.txt" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    expect(code).toBe(3);
    expect(lines.filter((l) => l === `warning: ${note}`)).toHaveLength(1);
    const journal = /journal: (\S+)/.exec(lines.join("\n"))![1]!;
    const last = JSON.parse(readFileSync(join(dir, journal), "utf8").trim().split("\n").at(-1)!) as Json;
    expect(last).toMatchObject({ type: "answer", kind: "stop", warnings: [note] });
  });

  it("an abort carries the warnings of the run too", async () => {
    const dir = roleRepo();
    const ctl = new AbortController();
    const info: CallInfo = { model: "sonnet", effort: null, turns: 1, calls: 1, costUsd: 0, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings: ["a note"] };
    const { answer } = await play(dir, {
      implementer: [
        () => {
          put(dir, "work.txt", "good\n");
          ctl.abort();
          return { kind: "ok", call: info };
        },
      ],
    }, { signal: ctl.signal });
    expect(answer).toMatchObject({ kind: "aborted", warnings: ["a note"] });
  });
});
