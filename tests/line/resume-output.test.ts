/** Brief 20, part 1, item 10: a stop says how to go on, with the real run id and the real paths. */
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { taskCycleCommand } from "../../src/commands/task-cycle.js";
import { git, pipelines, put, quiet } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "./role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

async function run(dir: string, responses: unknown[], text = "Write the work file", verify = "grep -q good work.txt") {
  const f = fake(responses);
  const lines: string[] = [];
  const code = await taskCycleCommand(text, { verify }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
  const id = /line-runs\/(r-\d{8}-\d{6})\//.exec(lines.join("\n"))?.[1] ?? "";
  return { code, lines, text: lines.join("\n"), id };
}

const nextLines = (lines: string[]): string[] => lines.filter((l) => l.startsWith("next: "));
const blockedAnswer = doneWith({ status: "BLOCKED", report: "no key", needsHumanDecision: [] });

describe("item 10: the stop says how to go on", () => {
  it("item 10: blocked prints the commands that fit it, with the real run id", async () => {
    const dir = roleRepo();
    const r = await run(dir, [blockedAnswer]);
    expect(r.code).toBe(3);
    expect(r.id).toMatch(/^r-\d{8}-\d{6}$/);
    const next = nextLines(r.lines);
    expect(next).toContain(`next: agent-stack resume ${r.id}`);
    expect(next.some((l) => l.startsWith(`next: agent-stack resume ${r.id} --comment "`))).toBe(true);
    expect(next.join("\n")).not.toContain("--allow-test");
    expect(next.join("\n")).not.toContain("--accept-norm");
    // The lines come after `reason:` and before `journal:`.
    expect(r.lines.indexOf(next[0]!)).toBeGreaterThan(r.lines.findIndex((l) => l.startsWith("reason:")));
    expect(r.lines.indexOf(next[0]!)).toBeLessThan(r.lines.findIndex((l) => l.startsWith("journal:")));
  });

  it("item 10: attempts-used prints the comment and the plain command", async () => {
    const dir = roleRepo();
    const bad = { ...doneWith(), writes: { "work.txt": "bad\n" } };
    const r = await run(dir, [bad, bad]);
    expect(r.text).toContain("stop: attempts-used");
    expect(nextLines(r.lines)).toContain(`next: agent-stack resume ${r.id}`);
    expect(nextLines(r.lines).some((l) => l.includes("--comment"))).toBe(true);
  });

  it("item 10: old-test prints --allow-test with the real paths of the changed old tests", async () => {
    const dir = roleRepo();
    put(dir, "a.test.js", "t\n");
    put(dir, "b.test.js", "t\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "test: old");
    const r = await run(dir, [{ ...doneWith(), writes: { "work.txt": "good\n", "a.test.js": "x\n", "b.test.js": "y\n" } }]);
    expect(r.text).toContain("stop: old-test");
    const allow = nextLines(r.lines).find((l) => l.includes("--allow-test"));
    expect(allow).toBe(`next: agent-stack resume ${r.id} --allow-test a.test.js --allow-test b.test.js`);
  });

  it("item 10: norms prints --accept-norm with a reason to give", async () => {
    const steps: Json[] = [{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"] }, { step: "commit" }];
    const dir = roleRepo({ pipelines: pipelines(steps) });
    put(dir, ".claude/bin/health", '#!/usr/bin/env bash\necho "  maxFileLines 450 limit 300 BROKEN"\necho "SLO broken: maxFileLines — fix"\nexit 1\n');
    chmodSync(join(dir, ".claude/bin/health"), 0o755);
    const r = await run(dir, [doneWith()], "Write the work file", "");
    expect(r.text, r.text).toContain("stop: norms");
    const next = nextLines(r.lines);
    expect(next.some((l) => l.startsWith(`next: agent-stack resume ${r.id} --accept-norm "`))).toBe(true);
  });

  it("item 10: a start that refuses a tree that is not clean names the resume of the stopped run of this branch and HEAD", async () => {
    const dir = roleRepo();
    const first = await run(dir, [blockedAnswer]);
    put(dir, "left-by-hand.txt", "x\n");
    // The id of a run is the time in seconds: the next run needs a new second.
    await new Promise((ok) => setTimeout(ok, 1100));
    const second = await run(dir, [doneWith(), reviewWith()], "A new task");
    expect(second.code).toBe(1);
    expect(second.text).toContain("the working tree is not clean");
    expect(second.text).toContain(`agent-stack resume ${first.id}`);
  });

  it("item 10: no stopped run of this HEAD, no such line", async () => {
    const dir = roleRepo();
    await run(dir, [blockedAnswer]);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: by hand");
    put(dir, "left-by-hand.txt", "x\n");
    await new Promise((ok) => setTimeout(ok, 1100));
    const second = await run(dir, [doneWith(), reviewWith()], "A new task");
    expect(second.text).toContain("the working tree is not clean");
    expect(second.text).not.toContain("agent-stack resume");
  });
});
