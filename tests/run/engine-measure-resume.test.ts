/**
 * measure2: the measure source at gate:measure and gate:accept. A resume with the same source runs nothing again; a
 * changed source runs the final check and the measurements again before any answer. Spec: docs/specs/measure2/SPEC.md, AC-9.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { writeRun } from "../../src/run/core/run-file/store.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TEST_CMD = "bash .git/test.sh";
const LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", TEST_CMD];
const LOG = ".git/measure.log";

const logged = (name: string, body: string): string => `#!/usr/bin/env bash\necho "${name}" >> ${LOG}\n${body}\n`;

/** A task-run repo whose test command and health are logging stubs; health is red while ok.flag is missing. */
function stubbed(redHealth: boolean): Repo {
  const r = repo({ test: TEST_CMD, run: { allowedCommands: LIST } });
  write(r.dir, ".git/test.sh", logged("tests", "exit 0"));
  const health = redHealth ? "[ -f ok.flag ] && exit 0\nexit 1" : "exit 0";
  for (const [name, body] of [["health", health], ["trace", "exit 0"]] as const) {
    write(r.dir, `.claude/bin/${name}`, logged(name, body));
    chmodSync(join(r.dir, `.claude/bin/${name}`), 0o755);
  }
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "chore: measurement stubs");
  return r;
}

const count = (r: Repo, name: string): number => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l === name).length : 0;
};

/** A task run up to the first stop (gate:measure when health is red, gate:accept when green). */
async function stopped(redHealth: boolean): Promise<Repo> {
  const r = stubbed(redHealth);
  r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
  expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
  expect(r.run().next).toBe(redHealth ? "gate:measure" : "gate:accept");
  return r;
}

describe("measure2 AC-9: the measure source", () => {
  it("measure2 AC-9: a resume with the same source shows the kept card and runs nothing again", async () => {
    const r = await stopped(true);
    const before = { tests: count(r, "tests"), health: count(r, "health"), trace: count(r, "trace") };
    const source = r.run().measures?.source;
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(text(r)).toContain("━━ Measure:");
    expect({ tests: count(r, "tests"), health: count(r, "health"), trace: count(r, "trace") }).toEqual(before);
    expect(r.run().measures?.source).toBe(source);
  });

  it("measure2 AC-9: a hand edit while gate:measure waits runs the measurements again before the answer", async () => {
    const r = await stopped(true);
    const before = { tests: count(r, "tests"), health: count(r, "health") };
    const source = r.run().measures?.source;
    write(r.dir, "hand.txt", "by hand\n");
    expect(await resumeRun({ ...r.opts({ gate: ["c"] }) }), text(r)).toBe(0);
    expect(count(r, "tests")).toBe(before.tests + 1);
    expect(count(r, "health")).toBe(before.health + 1);
    expect(r.run().measures?.source).not.toBe(source);
    expect(r.run().gates.at(-1)).toMatchObject({ gate: "gate:measure", decision: "cancel" });
  });

  it("measure2 AC-9: a new commit while gate:measure waits runs the measurements again", async () => {
    const r = await stopped(true);
    const before = count(r, "tests");
    write(r.dir, "hand.txt", "by hand\n");
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: hand commit");
    expect(await resumeRun({ ...r.opts({ gate: ["c"] }) }), text(r)).toBe(0);
    expect(count(r, "tests")).toBe(before + 1);
  });

  it("measure2 AC-9: a hand edit while gate:accept waits goes back to gate:measure, which measures again", async () => {
    const r = await stopped(false);
    const before = { tests: count(r, "tests"), health: count(r, "health") };
    write(r.dir, "hand.txt", "by hand\n");
    expect(await resumeRun({ ...r.opts({ gate: ["c"] }) }), text(r)).toBe(0);
    const run = r.run();
    expect(count(r, "tests")).toBe(before.tests + 1);
    expect(count(r, "health")).toBe(before.health + 1);
    expect(run.steps.filter((s) => s.step === "gate:measure").length).toBe(2);
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:accept", decision: "cancel" });
  });

  it("measure2 AC-9: an --answer given while the source changed at gate:measure is refused and nothing is recorded", async () => {
    const r = await stopped(true);
    const gates = r.run().gates.length;
    write(r.dir, "hand.txt", "by hand\n");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["a the limit is known"] }), text(r)).toBe(1);
    expect(text(r)).toContain("The gate changed since its card was shown");
    let run = r.run();
    expect(run.gates.length).toBe(gates);
    expect(run.next).toBe("gate:measure");
    expect(run.card?.gate).toBe("measure");
    const after = count(r, "tests");
    // The new card is kept with its measurements: the next resume runs nothing again.
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(count(r, "tests")).toBe(after);
    run = r.run();
    expect(run.gates.length).toBe(gates);
  });

  it("measure2 AC-9: an --answer given while the source changed at gate:accept is refused, measured again, nothing is recorded", async () => {
    const r = await stopped(false);
    const gates = r.run().gates.length;
    const before = count(r, "tests");
    write(r.dir, "hand.txt", "by hand\n");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["a"] }), text(r)).toBe(1);
    expect(text(r)).toContain("The gate changed since its card was shown");
    const run = r.run();
    expect(run.status).toBe("waiting");
    expect(run.next).toBe("gate:accept");
    expect(run.gates.length).toBe(gates);
    expect(count(r, "tests")).toBe(before + 1);
    expect(run.card?.gate).toBe("accept");
  });

  it("measure2 AC-9 (m4): an accept with a reason does not carry to a new source: a red result stops at gate:measure again", async () => {
    const r = await stopped(true);
    expect(await resumeRun({ ...r.opts({ gate: ["a the limit is known"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    const gates = r.run().gates.length;
    write(r.dir, "hand.txt", "by hand\n");
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:measure");
    expect(run.card?.gate).toBe("measure");
    expect(run.gates.length).toBe(gates);
  });

  it("measure2 AC-9: an old run file at gate:accept with no measures goes to gate:measure first", async () => {
    const r = await stopped(false);
    const before = count(r, "tests");
    const old = r.run();
    delete old.measures;
    writeRun(r.dir, old);
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:accept");
    expect(run.measures).toBeDefined();
    // Q1 (0.6.8): the test command already ran green on this tree in this run, so gate:measure does not run it again.
    expect(count(r, "tests")).toBe(before);
    expect(run.steps.filter((s) => s.step === "gate:measure").length).toBe(2);
  });
});
