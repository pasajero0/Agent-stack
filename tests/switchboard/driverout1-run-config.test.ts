/** driverout1 task 3: the runner reads its own keys of gates.json, and a key of the driver does not stop it. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startCommand } from "../../src/commands/start.js";
import { RunError } from "../../src/shared/errors.js";
import { loadRunnerConfig } from "../../src/switchboard/run-config.js";
import { runImports } from "../helpers/run-imports.js";
import { GATES, put, quiet, writes } from "../runner/cycle-fixtures.js";
import { cleanProjects, type Json } from "../runner/fixtures.js";
import { launch, resume } from "../runner/resume-fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "../runner/role-fixtures.js";
import { planText, story, storyRepo, task } from "../runner/story-fixtures.js";

const temps: string[] = [];
afterEach(() => {
  cleanProjects();
  cleanFakes();
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A temp project whose gates.json is the given text; no file when the text is null. */
function projectWith(text: string | null): string {
  const dir = mkdtempSync(join(tmpdir(), "driverout1-config-"));
  temps.push(dir);
  mkdirSync(join(dir, ".claude"));
  if (text !== null) writeFileSync(join(dir, ".claude", "gates.json"), text);
  return dir;
}

function refusal(dir: string): { message: string; exitCode: number } {
  try {
    loadRunnerConfig(dir);
  } catch (e) {
    if (e instanceof RunError) return { message: e.message, exitCode: e.exitCode };
    throw e;
  }
  throw new Error("no refusal");
}

const above0 = (key: string, got: string): string => `gates.json run.${key} must be a number above 0; got ${got}.`;
const whole = (got: string): string => `gates.json run.maxTurns must be a whole number above 0; got ${got}.`;
const text = (key: string, got: string): string => `gates.json ${key} must be a string; got ${got}.`;
const list = (key: string, got: string): string => `gates.json ${key} must be an array of strings; got ${got}.`;
const object = (key: string, got: string): string => `gates.json ${key} must be an object; got ${got}.`;

/** The texts of 0.7.2, written here: the driver reader goes, so nothing is compared with it. */
const BAD: [Json, string][] = [
  [{ run: "x" }, object("run", '"x"')],
  [{ commands: "pnpm test" }, object("commands", '"pnpm test"')],
  [{ commands: null }, object("commands", "null")],
  [{ run: { maxTurns: 0 } }, whole("0")],
  [{ run: { maxTurns: 2.5 } }, whole("2.5")],
  [{ run: { stepTimeoutMin: 0 } }, above0("stepTimeoutMin", "0")],
  [{ run: { checkTimeoutMin: "30" } }, above0("checkTimeoutMin", '"30"')],
  [{ run: { checkSilentMin: -1 } }, "gates.json run.checkSilentMin must be a number of minutes, 0 or above; got -1. Fix .claude/gates.json."],
  [{ run: { quietTimeoutMin: null } }, above0("quietTimeoutMin", "null")],
  [{ run: { loadWarn: 0 } }, above0("loadWarn", "0")],
  [{ run: { maxLoad: true } }, above0("maxLoad", "true")],
  [{ run: { loadResume: "low" } }, above0("loadResume", '"low"')],
  [{ run: { maxLoad: 10, loadResume: 10 } }, "gates.json run.loadResume (10) must be below run.maxLoad (10). Fix .claude/gates.json."],
  [{ run: { maxLoad: 10, loadResume: 5, loadWarn: 11 } }, "gates.json run.loadWarn (11) must not be above run.maxLoad (10). Fix .claude/gates.json."],
  [{ commands: { test: 5 } }, text("commands.test", "5")],
  [{ commands: { lint: false } }, text("commands.lint", "false")],
  [{ commands: { testFile: 1 } }, text("commands.testFile", "1")],
  [{ commands: { related: [] } }, text("commands.related", "[]")],
  [{ commands: { full: {} } }, text("commands.full", "{}")],
  [{ commands: { generate: ["a", 3] } }, `${list("commands.generate", '["a",3]')} Fix .claude/gates.json.`],
  [{ lintMatch: "*.ts" }, list("lintMatch", '"*.ts"')],
  [{ testGlobs: ["a", 3] }, list("testGlobs", '["a",3]')],
  [{ baseBranch: [] }, text("baseBranch", "[]")],
];

/** Every key that only the driver read, with a value the driver refused; no routing block. */
const driverKeys = (): Json => {
  const gates: Json = {
    ...GATES,
    run: { ...(GATES["run"] as Json), fuse: "x", attempts: 0, reviewSkip: 5, smallReviewLines: "x", awakeAtGateMin: -1 },
    driverTargets: 5,
    specFlow: "x",
  };
  delete gates["routing"];
  return gates;
};

describe("driverout1: the config reader of the runner", () => {
  it('driverout1 AC-10: a gates.json with run.fuse "x", run.attempts 0, driverTargets 5, specFlow "x" and no routing is read without a refusal', () => {
    const dir = projectWith(JSON.stringify({ run: { fuse: "x", attempts: 0, maxTurns: 7 }, driverTargets: 5, specFlow: "x" }));
    expect(loadRunnerConfig(dir)).toMatchObject({ maxTurns: 7, commands: { test: "", lint: "" }, baseBranch: "main" });
  });

  it("driverout1 AC-10: a bad value of each key of S1 and of commands is refused with the text of 0.7.2", () => {
    for (const [gates, message] of BAD) {
      expect(refusal(projectWith(JSON.stringify(gates))), message).toEqual({ message, exitCode: 1 });
    }
    const array = projectWith("[1,2]");
    expect(refusal(array).message).toBe(`${join(array, ".claude", "gates.json")} must contain a JSON object.`);
    const missing = projectWith(null);
    expect(refusal(missing).message).toContain(`Cannot read ${join(missing, ".claude", "gates.json")}: ENOENT`);
    expect(refusal(missing).message).toContain("generate` or fix the file.");
  });

  it("driverout1 AC-10: start, resume and story do not refuse for a driver key", async () => {
    const started = roleRepo();
    put(started, ".claude/gates.json", JSON.stringify(driverKeys()));
    const f = fake([doneWith(), reviewWith()]);
    const lines: string[] = [];
    const code = await startCommand("task", "Write the work file", { verify: "grep -q good work.txt" }, { projectDir: started, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    expect(code, lines.join("\n")).toBe(0);

    const stopped = roleRepo();
    put(stopped, ".claude/gates.json", JSON.stringify(driverKeys()));
    const first = await launch(stopped, { implementer: [() => ({ kind: "blocked", reason: "no key" })] });
    expect(first.answer.kind).toBe("stop");
    const again = await resume(stopped, { implementer: [writes(stopped)] }, { comment: "go" });
    expect(again.code, again.text).toBe(0);

    const dir = await storyRepo({ plan: planText(1) });
    put(dir, ".claude/gates.json", JSON.stringify(driverKeys()));
    const told = await story(dir, [...task(1), reviewWith()]);
    expect(told.code, told.text).toBe(0);
  }, 60_000); // three whole runs with git and the fake claude

  it("driverout1 AC-3: src/switchboard and src/shared import nothing from src/run", () => {
    expect(runImports(["src/switchboard", "src/shared"])).toEqual([]);
  });
});
