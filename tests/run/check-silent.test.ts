/**
 * Q1: the silence limit of a driver check. A check that prints no new output line for run.checkSilentMin minutes is
 * stopped as hung and run once more; a second silent run counts as timed out.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { runCheck } from "../../src/run/blocks/check/checks.js";
import { loadRunConfig } from "../../src/run/core/config/config.js";
import { runSettingDefaults } from "../../src/claude/gates.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, quickRepo, text, type Json, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);

const dirs: string[] = [];
afterEach(() => {
  cleanupProjects();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "check-silent-"));
  dirs.push(d);
  return d;
}

describe("Q1 silent: runCheck", () => {
  it("Q1 silent: a command with no output is stopped after the silent limit, as hung and timed out", async () => {
    const started = Date.now();
    const r = await runCheck("sleep 20", tmp(), 15_000, undefined, {}, undefined, 300);
    expect(r).toMatchObject({ timedOut: true, silent: true });
    expect(r.exit).not.toBe(0);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("Q1 silent: a command that keeps printing lines runs past the silent limit", async () => {
    const r = await runCheck("for i in 1 2 3 4 5 6; do echo $i; sleep 0.3; done", tmp(), 15_000, undefined, {}, undefined, 1200);
    expect(r.exit).toBe(0);
    expect(r.timedOut).toBeUndefined();
    expect(r.silent).toBeUndefined();
  });

  it("Q1 silent: a command that keeps printing is stopped by the full limit, not as hung", async () => {
    const r = await runCheck("while :; do echo x; sleep 0.1; done", tmp(), 1500, undefined, {}, undefined, 1000);
    expect(r.timedOut).toBe(true);
    expect(r.silent).toBeUndefined();
  });

  it("Q1 silent: output without a line end is not a new line", async () => {
    const r = await runCheck("for i in $(seq 1 100); do printf .; sleep 0.1; done", tmp(), 15_000, undefined, {}, undefined, 500);
    expect(r).toMatchObject({ timedOut: true, silent: true });
  });

  it("Q1 silent: a limit of 0 turns it off", async () => {
    const r = await runCheck("sleep 0.5", tmp(), 15_000, undefined, {}, undefined, 0);
    expect(r.exit).toBe(0);
    expect(r.silent).toBeUndefined();
  });
});

describe("Q1 silent: run.checkSilentMin", () => {
  const config = (run: Json): number => {
    const dir = tmp();
    mkdirSync(join(dir, ".claude"));
    const routing: unknown = JSON.parse(readFileSync(join(__dirname, "..", "..", "templates", "claude", "_routing.json"), "utf8"));
    writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ routing, run }));
    return loadRunConfig(dir).checkSilentMin;
  };

  it("Q1 silent: the default is 0 (off), a number above 0 is accepted, a negative or non-number value refuses the run", () => {
    expect(config({})).toBe(0);
    expect(runSettingDefaults().checkSilentMin).toBe(0);
    expect(config({ checkSilentMin: 0 })).toBe(0);
    expect(config({ checkSilentMin: 0.5 })).toBe(0.5);
    for (const v of [-1, "5", null]) expect(() => config({ checkSilentMin: v })).toThrow(/run\.checkSilentMin/);
  });

  it("Q1 silent: the gates.json schema has the key with its default", () => {
    const schema = JSON.parse(readFileSync(join(__dirname, "..", "..", "templates", "claude", "gates.schema.json"), "utf8")) as {
      properties: { run: { properties: Record<string, unknown> } };
    };
    expect(schema.properties.run.properties["checkSilentMin"]).toMatchObject({
      type: "number",
      minimum: 0,
      default: 0,
      description: expect.stringContaining("--reporter=verbose"),
    });
  });
});

// Each run of the check appends a line to .git/runs while .git/on exists. 0.02 min is a 1.2 s silent limit.
const SILENT = { checkSilentMin: 0.02 };
const COUNT = "if [ -f .git/on ]; then echo x >> .git/runs; fi";
const runs = (dir: string): number =>
  existsSync(join(dir, ".git/runs")) ? readFileSync(join(dir, ".git/runs"), "utf8").trim().split("\n").length : 0;

function checkRepo(body: string): Repo {
  const r = quickRepo({ test: "bash .git/check.sh", run: SILENT });
  write(r.dir, ".git/check.sh", `${body}\n`);
  return r;
}

const progress = (r: Repo): string => {
  const dir = join(r.dir, ".claude", "tmp", "runs");
  return readdirSync(dir)
    .map((id) => join(dir, id, "progress.log"))
    .filter((f) => existsSync(f))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
};

describe("Q1 silent: a driver check", () => {
  it("Q1 silent: a hung check is run once more, and a green second run goes on", async () => {
    const r = checkRepo(`${COUNT}; if [ -f .git/hang ]; then rm .git/hang; sleep 20; fi`);
    r.script([impl({ writes: { "notes.txt": "n\n", ".git/on": "", ".git/hang": "" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.run().tasks[0]?.attempts).toBe(1);
    expect(runs(r.dir)).toBe(2);
    expect(text(r)).toMatch(/hung, silent 0\.02 min, run again/);
    expect(progress(r)).toMatch(/hung, silent 0\.02 min, run again/);
  });

  it("Q1 silent: a check silent on both runs counts as timed out", async () => {
    const r = checkRepo(`${COUNT}; if [ -f .git/hang ]; then sleep 20; fi`);
    r.script([
      impl({ writes: { "notes.txt": "n\n", ".git/on": "", ".git/hang": "" } }),
      impl({ model: "opus", writes: { "more.txt": "x\n" }, deletes: [".git/hang"] }),
    ]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(r.run().tasks[0]?.attempts).toBe(2);
    // Two silent runs in the first attempt, one green run in the second.
    expect(runs(r.dir)).toBe(3);
    expect(r.logged()[2]?.prompt).toMatch(/timed out.*silent 0\.02 min.*checkSilentMin/);
  });
});
