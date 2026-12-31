/** hidden1 AC-7, AC-8, AC-9, AC-13, AC-15, AC-16: the step `hidden` on a complete hidden store, and the rule that keeps it in the end workflow. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { writeOutput } from "../../src/checks/hidden-store.js";
import { hiddenSettings } from "../../src/switchboard/run-config.js";
import { loadBoard } from "../../src/switchboard/load.js";
import { checkRules } from "../../src/switchboard/rules.js";
import type { Answer } from "../../src/runner/types.js";
import { storyCommand } from "../../src/commands/story.js";
import { projectKey } from "../../src/checks/hidden-paths.js";
import { put, quiet, workflows } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";
import { cleanFakes, fake, reviewWith, roleRepo } from "../runner/role-fixtures.js";
import { PLAN_ID, storyRepo, task } from "../runner/story-fixtures.js";
import { PLAN, SPEC, cleanHomes, completeStore, copiesLeft, exits, hiddenProject, runEnd } from "./hidden-fixtures.js";

const temps: string[] = [];

afterEach(() => {
  cleanProjects();
  cleanFakes();
  cleanHomes();
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A new temp folder that the test removes after it. */
function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

/** The stop of an answer, or a failure of the test. */
function stopOf(answer: Answer): Extract<Answer, { kind: "stop" }> {
  if (answer.kind !== "stop") throw new Error(`expected a stop, got ${answer.kind}${answer.kind === "refused" ? `: ${answer.reasons.join("; ")}` : ""}`);
  return answer;
}

const warningsOf = (answer: Answer): string[] => (answer.kind === "refused" ? [] : answer.warnings);

describe("hidden1 AC-7: a criterion with no check file", () => {
  it.each([
    ["the reason of the role", { "AC-3": "it is about a screen" }, "hidden not checked AC-3: it is about a screen"],
    ["no reason given", {}, "hidden not checked AC-3: no reason given"],
  ])("hidden1 AC-7: a criterion with no file gives a not checked line (%s), and is counted neither as passed nor as red", async (_name, notes, line) => {
    const p = hiddenProject();
    completeStore(p, { files: { "h1-AC-1.sh": exits(0), "h1-AC-2.sh": exits(0) }, base: { "h1-AC-1.sh": 1, "h1-AC-2.sh": 1 }, notes });
    const answer = await runEnd(p);
    expect(answer.kind).toBe("done");
    expect(warningsOf(answer)).toContain(line);
    expect(warningsOf(answer)).toContain("hidden: 2 of 2 passed; 0 red; 0 set aside; 0 did not start; 1 not checked; 0 green before");
  });
});

describe("hidden1 AC-8: a check that does not start in both copies", () => {
  it("hidden1 AC-8: a file that exits 2 in the base copy and on the result stops the run blocked and counts as did not start, never as passed", async () => {
    const p = hiddenProject();
    completeStore(p, { files: { "h1-AC-1.sh": exits(2), "h1-AC-2.sh": exits(0) }, base: { "h1-AC-1.sh": 2, "h1-AC-2.sh": 1 } });
    const stop = stopOf(await runEnd(p));
    expect(stop.name).toBe("blocked");
    expect(stop.reason).toContain("hidden did not start AC-1: exit 2");
    expect(stop.reason).not.toContain("hidden red");
    expect(stop.warnings).toContain("hidden: 1 of 2 passed; 0 red; 0 set aside; 1 did not start; 1 not checked; 0 green before");
    expect(copiesLeft(p)).toEqual([]);
  });
});

describe("hidden1 AC-9: a check that ended with 0 or 1 in the base copy", () => {
  it("hidden1 AC-9: a file with base exit 1 that exits 3 on the result counts as red and the step is red", async () => {
    const p = hiddenProject();
    completeStore(p, { files: { "h1-AC-1.sh": exits(3), "h1-AC-2.sh": exits(0) }, base: { "h1-AC-1.sh": 1, "h1-AC-2.sh": 1 } });
    const stop = stopOf(await runEnd(p));
    expect(stop.red).toBe(true);
    expect(stop.steps.at(-1)?.outcome).toBe("red");
    expect(stop.reason).toBe("hidden red AC-1: one.");
    expect(stop.warnings).toContain("hidden: 1 of 2 passed; 1 red; 0 set aside; 0 did not start; 1 not checked; 0 green before");
    expect(copiesLeft(p)).toEqual([]);
  });
});

describe("hidden1 AC-13: what the step needs is set before anything is made", () => {
  it.each([
    ["hidden.command is empty", { command: "" }, "hidden.command"],
    ["hidden.command has no {file}", { command: "sh -e check.sh" }, "hidden.command"],
    ["the role acceptance-writer is missing", { role: false }, "acceptance-writer"],
  ])("hidden1 AC-13: %s: the run stops blocked with one line that names the key, and no copy is made", async (_name, over, key) => {
    const p = hiddenProject(over);
    completeStore(p, { files: { "h1-AC-1.sh": exits(0) } });
    const stop = stopOf(await runEnd(p));
    expect(stop.name).toBe("blocked");
    expect(stop.reason.split("\n")).toHaveLength(1);
    expect(stop.reason).toContain(key);
    expect(copiesLeft(p)).toEqual([]);
  });
});

describe("hidden1 AC-15: the spec changed after the checks were written", () => {
  it("hidden1 AC-15: a store with another spec.sha256 stops the run blocked with the spec file and the --new-hidden command, and runs nothing", async () => {
    const p = hiddenProject();
    completeStore(p, { files: { "h1-AC-1.sh": exits(0) }, sha: "0".repeat(64) });
    const stop = stopOf(await runEnd(p));
    expect(stop.name).toBe("blocked");
    expect(stop.reason.split("\n")).toHaveLength(1);
    expect(stop.reason).toContain(SPEC);
    expect(stop.reason).toContain(`agent-stack story ${PLAN} --new-hidden`);
    expect(existsSync(join(p.store, "output"))).toBe(false);
    expect(copiesLeft(p)).toEqual([]);
  });
});

describe("hidden1 AC-16: a story with no step hidden runs as today", () => {
  it("hidden1 AC-16: a story whose end workflow has no step hidden ends done with no hidden store, no hidden line and no copy", async () => {
    const dir = await storyRepo();
    const home = join(dir, ".claude", "tmp", "home-of-the-test");
    const f = fake([...task(1), ...task(2), reviewWith()]);
    const lines: string[] = [];
    const code = await storyCommand(PLAN_ID, {}, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet(), home });
    expect(code).toBe(0);
    expect(existsSync(join(home, ".agent-stack"))).toBe(false);
    expect(lines.filter((l) => l.startsWith("hidden"))).toEqual([]);
    const report = readFileSync(join(dir, ".claude", "tmp", "workflow-runs", `story-${PLAN_ID}.report.md`), "utf8");
    expect(report.split("\n").filter((l) => l.startsWith("hidden"))).toEqual([]);
    expect(readdirSync(tmpdir()).filter((n) => n.startsWith(`agent-stack-hidden-${projectKey(dir)}-`))).toEqual([]);
  });

  it("hidden1 AC-16: a step that runs hidden outside the end workflow, or with another name, is a mistake of the rules that names the file, the workflow and the step", () => {
    const outside = roleRepo({ workflows: workflows([{ step: "hidden", run: ["hidden"] }]) });
    const loaded = loadBoard(outside);
    expect(loaded.board).not.toBeNull();
    const text = checkRules(loaded.board!).mistakes.join("\n");
    expect(text).toContain('workflows.json: task.steps[0]: step "hidden"');
    expect(text).toContain("is not the end workflow of");
    const p = hiddenProject();
    put(p.dir, ".agents/switchboard/workflows.json", JSON.stringify({ ...workflows(), plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] }, "story-end": { steps: [{ step: "hidden", run: ["hidden", "test"] }] } }));
    const other = checkRules(loadBoard(p.dir).board!).mistakes.join("\n");
    expect(other).toContain('workflows.json: story-end.steps[0]: step "hidden" runs "hidden" with another name');
    expect(other).not.toContain("is not the end workflow of");
  });
});

describe("the output files of the hidden store", () => {
  it("hidden output: a/b.sh and a__b.sh write two files, and the folder structure is kept under output", () => {
    const dir = temp("hidden-output-");
    writeOutput(dir, "base", "a/b.sh", "first");
    writeOutput(dir, "base", "a__b.sh", "second");
    expect(readFileSync(join(dir, "output", "base", "a", "b.sh.txt"), "utf8")).toBe("first");
    expect(readFileSync(join(dir, "output", "base", "a__b.sh.txt"), "utf8")).toBe("second");
    expect(readdirSync(join(dir, "output", "base")).sort()).toEqual(["a", "a__b.sh.txt"]);
  });
});

interface HiddenSchema {
  properties: { hidden: { properties: Record<string, { default?: unknown }> } };
}

describe("the defaults of hidden in the schema", () => {
  it("hidden defaults: hidden.command and hidden.dir of the schema equal hiddenSettings of a project without the key hidden", () => {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const schema = JSON.parse(readFileSync(join(root, "templates/claude/gates.schema.json"), "utf8")) as HiddenSchema;
    const dir = temp("hidden-defaults-");
    mkdirSync(join(dir, ".claude"), { recursive: true });
    writeFileSync(join(dir, ".claude", "gates.json"), "{}\n");
    const props = schema.properties.hidden.properties;
    expect({ command: props["command"]?.default, dir: props["dir"]?.default }).toEqual(hiddenSettings(dir));
  });
});
