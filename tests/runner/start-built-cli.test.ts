import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildCli, removeBuild } from "../built-cli.js";
import { cleanEnv, spawnSync } from "../child-env.js";
import { git } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

describe("agent-stack start: the built CLI", () => {
  let build = "";
  let bin = "";

  beforeAll(() => {
    ({ dir: build, bin } = buildCli("start-built-cli-"));
  }, 180_000);

  afterAll(() => removeBuild(build));

  it("9: the built CLI: a commit exits 0, a stop exits 3, a refusal exits 1", () => {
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
  }, 90_000);

  it("the built CLI: the old command and the old flag are gone, and start with one argument is refused", () => {
    const cli = (...args: string[]) => spawnSync(process.execPath, [bin, ...args], { cwd: roleRepo(), encoding: "utf8", env: cleanEnv(fake([]).env), timeout: 60_000 });
    const old = cli("task-cycle", "x");
    expect(old.status).not.toBe(0);
    expect(old.stderr).toContain("unknown command");
    const flag = cli("start", "task", "x", "--pipeline", "spec");
    expect(flag.status).not.toBe(0);
    expect(flag.stderr).toContain("unknown option");
    const one = cli("start", "task");
    expect(one.status).toBe(1);
    expect(one.stdout).toContain('agent-stack start task "fix the sum"');
  }, 90_000);
});
