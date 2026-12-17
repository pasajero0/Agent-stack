import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { startCommand } from "../../src/commands/start.js";
import { cleanEnv, spawnSync } from "../child-env.js";
import { git, put, quiet } from "./cycle-fixtures.js";
import { cleanProjects, ROLES } from "./fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

async function run(dir: string, responses: unknown[], text = "Write the work file", options: { verify?: string; workflow?: string } = {}) {
  const f = fake(responses);
  const lines: string[] = [];
  const { workflow = "task", ...rest } = options;
  const code = await startCommand(workflow, text, { verify: "grep -q good work.txt", ...rest }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
  return { code, lines, text: lines.join("\n"), log: f.log() };
}

describe("agent-stack start task (group 9)", () => {
  it("9: a task to a commit: exit 0, a line per step, the commit and the journal path", async () => {
    const dir = roleRepo();
    const r = await run(dir, [doneWith(), reviewWith()]);
    expect(r.code).toBe(0);
    expect(r.lines.filter((l) => l.startsWith("step "))).toEqual([
      expect.stringMatching(/^step code#1 implementer ok \d+s$/),
      expect.stringMatching(/^step checks#1 test, task-verify ok \d+s$/),
      expect.stringMatching(/^step review#1 code-reviewer ok \d+s$/),
      expect.stringMatching(/^step commit#1 commit ok \d+s$/),
    ]);
    expect(r.text).toContain(`done: commit ${git(dir, "rev-parse", "--short", "HEAD")}`);
    expect(git(dir, "log", "-1", "--format=%s")).toBe("feat(task): add the work");
    const journal = /journal: (\S+)/.exec(r.text)?.[1];
    expect(journal).toMatch(/^\.claude\/tmp\/workflow-runs\/r-\d{8}-\d{6}\/journal\.jsonl$/);
    expect(readFileSync(join(dir, journal!), "utf8").trim().split("\n")).toHaveLength(5);
  });

  it("9: the verify flag is the verify of the task", async () => {
    const dir = roleRepo();
    const r = await run(dir, [doneWith(), doneWith()], "x", { verify: "grep -q never work.txt" });
    expect(r.code).toBe(3);
    expect(r.text).toContain("`grep -q never work.txt` failed");
  });

  it("9: a stop: exit 3, the name, the reason and the journal path, and no question line when no role asked", async () => {
    const dir = roleRepo();
    const bad = reviewWith({ findings: [{ severity: "critical", text: "the sum is wrong" }] });
    const r = await run(dir, [doneWith(), bad, doneWith(), bad]);
    expect(r.code).toBe(3);
    expect(r.text).toContain("stop: attempts-used");
    expect(r.text).not.toContain("question:");
    expect(r.text).toContain("the sum is wrong");
    expect(r.text).toMatch(/journal: \.claude\/tmp\/workflow-runs\//);
    expect(git(dir, "rev-list", "--count", "HEAD")).toBe("1");
  });

  it("9: a stop prints one question line for each question the role asked, between the name and the reason", async () => {
    const dir = roleRepo();
    const blocked = { status: "BLOCKED", report: "no key", needsHumanDecision: ["which key?", "which port?"] };
    const r = await run(dir, [doneWith({ ...blocked })]);
    expect(r.code).toBe(3);
    const i = r.lines.indexOf("stop: blocked");
    expect(r.lines.slice(i, i + 4)).toEqual(["stop: blocked", "question: which key?", "question: which port?", "reason: no key"]);
    expect(r.lines.some((l) => l.startsWith("warning: question for a human"))).toBe(false);
  });

  it("9: a refusal: exit 1, each reason, no call, and no journal folder", async () => {
    const dir = roleRepo({ agents: ["implementer"] });
    const r = await run(dir, [doneWith()]);
    expect(r.code).toBe(1);
    expect(r.text).toContain("refused");
    expect(r.text).toContain(".claude/agents/code-reviewer.md");
    expect(r.log).toHaveLength(0);
    expect(existsSync(join(dir, ".claude", "tmp", "workflow-runs"))).toBe(false);
  });

  it("9: a workflow that does not exist is a refusal, with a hint", async () => {
    const dir = roleRepo();
    const r = await run(dir, [], "x", { workflow: "tsak" });
    expect(r.code).toBe(1);
    expect(r.text).toContain('did you mean "task"');
  });

  it("9: an empty task text is a refusal", async () => {
    const dir = roleRepo();
    const r = await run(dir, [], "   ");
    expect(r.code).toBe(1);
    expect(r.text).toContain("task text");
  });

  it("9: a dirty tree is a refusal and nothing changes", async () => {
    const dir = roleRepo();
    put(dir, "old.txt", "changed\n");
    const r = await run(dir, [doneWith()]);
    expect(r.code).toBe(1);
    expect(r.text).toContain("not clean");
    expect(r.log).toHaveLength(0);
  });

  it("9: an abort ends with exit 1 and the journal says aborted", async () => {
    const dir = roleRepo();
    const f = fake([{ ...doneWith(), sleepMs: 8000 }]);
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 700);
    const lines: string[] = [];
    const code = await startCommand("task", "x", { verify: "" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet(), signal: ctl.signal });
    expect(code).toBe(1);
    expect(lines).toContain("aborted");
    const file = join(dir, lines.find((l) => l.startsWith("journal: "))!.slice("journal: ".length));
    const last = readFileSync(file, "utf8").trim().split("\n").at(-1)!;
    expect(JSON.parse(last)).toMatchObject({ type: "answer", kind: "aborted" });
  });

  it("9: the warnings of the roles are in the final output of a done task", async () => {
    const dir = roleRepo();
    const out = doneWith({ needsHumanDecision: ["which port?"] });
    const r = await run(dir, [out, reviewWith({ findings: [{ severity: "warning", text: "a name is vague" }] })]);
    expect(r.code).toBe(0);
    expect(r.lines).toContain("warning: question for a human: which port?");
    expect(r.lines.some((l) => l.startsWith("warning: ") && l.includes("a name is vague"))).toBe(true);
  });

  it("9: the built CLI: a commit exits 0, a stop exits 3, a refusal exits 1", () => {
    const bin = fileURLToPath(new URL("../../bin/cli.mjs", import.meta.url));
    if (!existsSync(join(dirname(bin), "..", "dist", "index.js"))) throw new Error("run pnpm build first: this test runs the built CLI");
    const cli = (dir: string, responses: unknown[], ...args: string[]) => {
      return spawnSync(process.execPath, [bin, "start", "task", ...args], { cwd: dir, encoding: "utf8", env: cleanEnv(fake(responses).env), timeout: 60_000 });
    };
    const verify = ["--verify", "grep -q good work.txt"];
    const done = roleRepo();
    const a = cli(done, [doneWith(), reviewWith()], "Write the work file", ...verify);
    expect(a.status).toBe(0);
    expect(a.stdout).toContain("done: commit");
    expect(git(done, "log", "-1", "--format=%s")).toBe("feat(task): add the work");
    const stopped = roleRepo();
    const bad = reviewWith({ findings: [{ severity: "critical", text: "the sum is wrong" }] });
    const b = cli(stopped, [doneWith(), bad, doneWith(), bad], "Write the work file", ...verify);
    expect(b.status).toBe(3);
    expect(b.stdout).toContain("stop: attempts-used");
    const refused = roleRepo({ agents: ["implementer"] });
    const c = cli(refused, [], "Write the work file");
    expect(c.status).toBe(1);
    expect(c.stdout).toContain(".claude/agents/code-reviewer.md");
  });

  it("9: the messages about a role name the roles file of the index", async () => {
    const roles = { ...ROLES, implementer: { ...ROLES.implementer, agent: "other-agent" } };
    const dir = roleRepo({ roles });
    renameSync(join(dir, ".agents/switchboard/roles.json"), join(dir, ".agents/switchboard/people.json"));
    put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./people.json" }));
    const r = await run(dir, []);
    expect(r.code).toBe(1);
    expect(r.text).toContain('people.json: implementer: no adapter for agent "other-agent"');
    expect(r.text).not.toContain("roles.json");
  });

  it("9: a missing roles.json is a refusal that names the file", async () => {
    const dir = roleRepo();
    rmSync(join(dir, ".agents/switchboard/roles.json"));
    const r = await run(dir, []);
    expect(r.code).toBe(1);
    expect(r.text).toContain("roles.json");
  });
});
