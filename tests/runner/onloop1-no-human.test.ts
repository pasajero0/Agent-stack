/** onloop1 AC-7: the operator chat goes from the spec to the story report with its own calls only; no human answers. */
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acceptCommand } from "../../src/commands/accept.js";
import { resumeCommand } from "../../src/commands/resume.js";
import { startCommand } from "../../src/commands/start.js";
import { storyCommand } from "../../src/commands/story.js";
import { runHook } from "../hooks/fixture.js";
import { commitFiles } from "./resume-more-fixtures.js";
import { writeGates } from "./gate-fixtures.js";
import { put, quiet } from "./cycle-fixtures.js";
import { cleanProjects, ROLES, type Json } from "./fixtures.js";
import { cleanFakes, fake, reviewWith, roleRepo } from "./role-fixtures.js";
import { planText, writesFile } from "./story-fixtures.js";

const GUARD = fileURLToPath(new URL("../../templates/claude/hooks/guard-bash.sh", import.meta.url));
const CHAT = { CLAUDECODE: "1" };
const WORDS = ["accept", "allow-test", "accept-norm"];
const WF = ".claude/tmp/workflow-runs";
const REASON = "the sum changes on purpose";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  cleanProjects();
  cleanFakes();
});

const never = (): Promise<string> => Promise.reject(new Error("a human was asked: the operator chat has no terminal"));
const writer = (path: string, text: string): Json => ({ writes: { [path]: text }, output: { status: "DONE", report: `wrote ${path}`, commit: { type: "docs", subject: `write ${path}` }, needsHumanDecision: [] } });
const idIn = (lines: string[]): string => lines.join("\n").match(/r-\d{8}-\d{6}/)?.[0] ?? "";

/** The project of the story: gated plan, the story file, one committed old test, a role that writes only docs, and the list. */
function project(list: string[]): string {
  const steps = [{ step: "write", role: "doc-writer" }, { step: "commit" }];
  const task = { attempts: 2, steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["test", "task-verify"], onRed: "code" }, { step: "review", role: "code-reviewer", onRed: "code" }, { step: "commit", onRed: "code" }] };
  const workflows = {
    spec: { attempts: 2, steps },
    plan: { attempts: 2, steps },
    task,
    "story-end": { steps: [{ step: "review", role: "code-reviewer" }, { step: "checks", run: ["test"] }] },
  };
  const dir = roleRepo({ workflows, roles: { ...ROLES, "doc-writer": { agent: "claude-code", model: "sonnet", writes: ["docs"] } } });
  writeGates(dir, { plan: { after: ["spec"] } });
  put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", story: "./story.json", gates: "./gates.json" }));
  put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: ["test"], end: "story-end", fix: "task", fixes: 1 }));
  const file = join(dir, ".claude/gates.json");
  const gates = JSON.parse(readFileSync(file, "utf8")) as Json;
  writeFileSync(file, JSON.stringify({ ...gates, run: { ...(gates["run"] as Json), operatorAnswers: list } }, null, 2));
  copyFileSync(GUARD, join(dir, ".claude/hooks/guard-bash.sh"));
  commitFiles(dir, { "a.test.js": "t\n" });
  return dir;
}

/** What the hook says to a command of the operator chat, as the chat calls it: in auto mode, from the project folder. */
function hookSays(dir: string, command: string): string {
  const input = { tool_name: "Bash", tool_input: { command }, permission_mode: "auto", cwd: dir };
  const r = runHook(dir, "guard-bash.sh", input, { AGENT_STACK_RUN: "", AGENT_STACK_OWNER: "" });
  expect(r.code, r.stderr).toBe(0);
  return (JSON.parse(r.stdout) as { hookSpecificOutput: { permissionDecision: string } }).hookSpecificOutput.permissionDecision;
}

async function started(dir: string, workflow: string, day: number, responses: unknown[], after?: string): Promise<string> {
  vi.setSystemTime(new Date(2026, 11, day, 9, 0, 0));
  const lines: string[] = [];
  const code = await startCommand(workflow, `Write the ${workflow}`, { ...(after === undefined ? {} : { after }) }, { projectDir: dir, out: (l) => lines.push(l), env: fake(responses).env, machine: quiet() });
  expect(code, lines.join("\n")).toBe(0);
  return idIn(lines);
}

async function accepted(dir: string, id: string): Promise<string[]> {
  const lines: string[] = [];
  const code = await acceptCommand(id, { projectDir: dir, out: (l) => lines.push(l), env: CHAT, tty: false, ask: never, popup: true });
  expect(code, lines.join("\n")).toBe(0);
  return lines;
}

describe("onloop1 AC-7: no human from the spec to the report", () => {
  it("onloop1 AC-7: spec, plan and a story with an old-test stop reach the report with calls of the operator chat only", async () => {
    const dir = project(WORDS);
    const spec = await started(dir, "spec", 20, [writer("docs/specs/s1/SPEC.md", "# Spec\n\n- **AC-1:** one.\n- **AC-2:** two.\n")]);
    expect(hookSays(dir, `agent-stack accept ${spec} --popup`)).toBe("allow");
    await accepted(dir, spec);

    const plan = await started(dir, "plan", 21, [writer("docs/specs/s1/PLAN.md", planText())], spec);
    expect(plan).not.toBe(spec);
    expect(hookSays(dir, `agent-stack accept ${plan} --popup`)).toBe("allow");
    await accepted(dir, plan);

    // The first task changes the old test: the story stops with old-test.
    const changed = { ...writesFile(1), writes: { "t1.txt": "good\n", "work.txt": "good\n", "a.test.js": "changed\n" } };
    vi.setSystemTime(new Date(2026, 11, 22, 9, 0, 0));
    const first: string[] = [];
    const stopped = await storyCommand(plan, {}, { projectDir: dir, out: (l) => first.push(l), env: fake([changed]).env, machine: quiet() });
    expect(stopped, first.join("\n")).toBe(3);
    const stoppedRun = /^story stop: task 1 \(run (r-\d{8}-\d{6})\)/.exec(first.find((l) => l.startsWith("story stop:")) ?? "")?.[1] ?? "";
    expect(stoppedRun, first.join("\n")).not.toBe("");

    const resumeText = `agent-stack resume ${stoppedRun} --allow-test a.test.js --comment "${REASON}" --popup`;
    expect(hookSays(dir, resumeText)).toBe("allow");
    const lines: string[] = [];
    const f = fake([writesFile(1), reviewWith()]);
    const code = await resumeCommand(stoppedRun, { allowTest: ["a.test.js"], comment: REASON, popup: true }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet(), human: CHAT, tty: false, ask: never });
    expect(code, lines.join("\n")).toBe(0);

    const end: string[] = [];
    const done = await storyCommand(plan, {}, { projectDir: dir, out: (l) => end.push(l), env: fake([writesFile(2), reviewWith(), reviewWith()]).env, machine: quiet() });
    expect(done, end.join("\n")).toBe(0);
    expect(end.join("\n")).toContain("story done");

    const report = readFileSync(join(dir, WF, `story-${plan}.report.md`), "utf8");
    expect(report).toContain(`- ${spec} (spec), accepted: operator`);
    expect(report).toContain(`- ${plan} (plan), accepted: operator`);
    expect(report).toContain(`  - operator answered: \`${REASON}\``);
    expect(report).toContain("  - operator allowed old tests: `a.test.js`");
    const rest = report.split("\n").slice(report.split("\n").indexOf("## Decisions") + 1);
    const decisions = rest.slice(0, rest.findIndex((l) => l.startsWith("## "))).filter((l) => l !== "");
    expect(decisions.filter((l) => /\bhuman\b|outside Claude Code/i.test(l))).toEqual([]);
  });

  it("onloop1 AC-7: with an empty list guard-bash asks for the first accept, so the setting is what lets the first test pass", async () => {
    const dir = project([]);
    const spec = await started(dir, "spec", 20, [writer("docs/specs/s1/SPEC.md", "# Spec\n\n- **AC-1:** one.\n")]);
    expect(hookSays(dir, `agent-stack accept ${spec} --popup`)).toBe("ask");
  });
});
