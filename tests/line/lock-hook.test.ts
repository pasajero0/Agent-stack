/** End to end (B1): the command task-cycle, the template hooks and codeBy "driver": the writer's Edit of code passes spec-gate. */
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildHarnessFiles } from "../../src/claude/harness.js";
import { taskCycleCommand } from "../../src/commands/task-cycle.js";
import { TS_PARAMS } from "../hooks/fixture.js";
import { quiet } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

/** The template hooks, as `agent-stack generate` writes them, in the project. */
function withHooks(dir: string): void {
  for (const f of buildHarnessFiles(TS_PARAMS)) {
    if (!f.path.startsWith(".claude/hooks/")) continue;
    const full = join(dir, f.path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, f.content);
    chmodSync(full, 0o755);
  }
}

describe("task-cycle with the template hooks (B1)", () => {
  it("from inside the call of the writer, spec-gate passes an Edit of code; without the run id it blocks", async () => {
    const dir = roleRepo();
    withHooks(dir);
    const input = JSON.stringify({ tool_name: "Edit", tool_input: { file_path: join(dir, "src/app.ts"), old_string: "a", new_string: "b" } });
    mkdirSync(join(dir, ".claude", "tmp"), { recursive: true });
    writeFileSync(join(dir, ".claude", "tmp", "gate-input.json"), input);
    const probe = [
      `export CLAUDE_PROJECT_DIR='${dir}'`,
      "bash .claude/hooks/spec-gate.sh < .claude/tmp/gate-input.json > .claude/tmp/with-run.out 2>&1; echo $? > .claude/tmp/with-run.code",
      "env -u AGENT_STACK_RUN bash .claude/hooks/spec-gate.sh < .claude/tmp/gate-input.json > .claude/tmp/without.out 2>&1; echo $? > .claude/tmp/without.code",
    ].join("; ");
    const f = fake([{ ...doneWith(), exec: probe }, reviewWith()]);
    const lines: string[] = [];
    const code = await taskCycleCommand("Write the work file", { verify: "grep -q good work.txt" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    expect(code, lines.join("\n")).toBe(0);
    const read = (name: string): string => readFileSync(join(dir, ".claude", "tmp", name), "utf8").trim();
    expect(read("with-run.code"), read("with-run.out")).toBe("0");
    expect(read("without.code")).toBe("2");
    expect(read("without.out")).toContain("only the driver edits code here");
  });
});
