import { afterEach, describe, expect, it } from "vitest";
import { taskCycleCommand } from "../../src/commands/task-cycle.js";
import { GATES, pipelines, put, quiet, STEPS } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const CHECKS = STEPS.map((s) => (s["step"] === "checks" ? { ...s, run: ["test", "lint", "task-verify"] } : s));

/** Runs the command with the fake `claude`; `commands` replaces those of gates.json. Returns the line of the checks step. */
async function checksLine(commands: Record<string, unknown>, verify: string): Promise<string> {
  const dir = roleRepo({ pipelines: pipelines(CHECKS) });
  put(dir, ".claude/gates.json", JSON.stringify({ ...GATES, commands: { ...(GATES["commands"] as object), ...commands } }));
  const f = fake([doneWith(), reviewWith()]);
  const lines: string[] = [];
  await taskCycleCommand("Write the work file", { verify }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
  const line = lines.find((l) => l.startsWith("step checks#1 "));
  if (line === undefined) throw new Error(`no checks line in:\n${lines.join("\n")}`);
  return line;
}

describe("the screen says which check did not run", () => {
  it("all ran: the names stay as they are", async () => {
    expect(await checksLine({}, "grep -q good work.txt")).toMatch(/^step checks#1 test, lint, task-verify ok \d+s$/);
  });

  it("one has no file for its {files}: its name says (not run)", async () => {
    expect(await checksLine({ lint: "sh mark.sh {files}" }, "grep -q good work.txt")).toMatch(/^step checks#1 test, lint \(not run\), task-verify ok \d+s$/);
  });

  it("a {files} command with no file and an absent verify: each name says (not run)", async () => {
    expect(await checksLine({ lint: "sh mark.sh {files}" }, "")).toMatch(/^step checks#1 test, lint \(not run\), task-verify \(not run\) ok \d+s$/);
  });
});
