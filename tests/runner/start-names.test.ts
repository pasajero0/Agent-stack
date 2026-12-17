import { afterEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { startCommand } from "../../src/commands/start.js";
import { cleanEnv, spawnSync } from "../child-env.js";
import { quiet } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, fake, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

async function start(dir: string, name: string, text: string): Promise<{ code: number; text: string }> {
  const lines: string[] = [];
  const code = await startCommand(name, text, {}, { projectDir: dir, out: (l) => lines.push(l), env: fake([]).env, machine: quiet() });
  return { code, text: lines.join("\n") };
}

describe("agent-stack start <workflow> <text> (brief 21, point 1)", () => {
  it("a name with no text is refused, with the workflows of the switchboard and one example", async () => {
    const r = await start(roleRepo(), "task", "");
    expect(r.code).toBe(1);
    expect(r.text).toContain("the workflows: task");
    expect(r.text).toContain('agent-stack start task "fix the sum"');
  });

  it("a close name with no text gets the same refusal as with a text: the hint, the same words", async () => {
    const withText = await start(roleRepo(), "tsak", "x");
    const noText = await start(roleRepo(), "tsak", "");
    expect(noText.code).toBe(1);
    expect(noText.text).toContain('did you mean "task"?');
    const same = 'has no workflow "tsak"; did you mean "task"? the workflows: task; for example: agent-stack start task "fix the sum"';
    expect(noText.text).toContain(same);
    expect(withText.text).toContain(same);
  });

  it("a name that is not a workflow is refused, with the workflows and the example", async () => {
    const r = await start(roleRepo(), "nope", "x");
    expect(r.code).toBe(1);
    expect(r.text).toContain('has no workflow "nope"');
    expect(r.text).toContain("the workflows: task");
    expect(r.text).toContain('agent-stack start task "fix the sum"');
  });

  it("a close name gets the hint that suggest.ts gives", async () => {
    const r = await start(roleRepo(), "tsak", "x");
    expect(r.code).toBe(1);
    expect(r.text).toContain('did you mean "task"?');
  });

  it("the built CLI: the old command and the old flag are gone, and start with one argument is refused", () => {
    const bin = fileURLToPath(new URL("../../bin/cli.mjs", import.meta.url));
    if (!existsSync(join(dirname(bin), "..", "dist", "index.js"))) throw new Error("run pnpm build first: this test runs the built CLI");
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
  });
});
