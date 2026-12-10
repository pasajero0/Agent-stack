/**
 * measure2: the stops of gate:measure that are not a red card. health or trace that cannot run (exit 2, missing) and a
 * timeout exit 1 with `next` kept and no card; a refused command stops at gate:limit; an empty test command is
 * skipped; a test command's exit 2 is red. Spec: docs/specs/measure2/SPEC.md, AC-8, AC-10.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, patchGates, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { plan, toPlanApprove, twoTasksDone } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TEST_CMD = "bash .git/test.sh";
const LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", TEST_CMD];
const LOG = ".git/measure.log";

const logged = (name: string, body: string): string =>
  `#!/usr/bin/env bash\necho "${name} $* run=\${AGENT_STACK_RUN:-none}" >> ${LOG}\n[ "\${1:-}" = "--terms" ] && exit 0\n${body}\n`;

/** A repo whose test command, health and trace are logging stubs; every stub is committed. */
function stubbed(o: { test?: string; health?: string; trace?: string; run?: Record<string, unknown>; emptyTest?: boolean } = {}): Repo {
  const r = repo({ test: o.emptyTest === true ? "" : TEST_CMD, run: { allowedCommands: LIST, ...(o.run ?? {}) } });
  write(r.dir, ".git/test.sh", logged("tests", o.test ?? "exit 0"));
  for (const [name, body] of [["health", o.health ?? "exit 0"], ["trace", o.trace ?? "exit 0"]] as const) {
    const path = `.claude/bin/${name}`;
    write(r.dir, path, logged(name, body));
    chmodSync(join(r.dir, path), 0o755);
  }
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "chore: measurement stubs");
  return r;
}

const lines = (r: Repo): string[] => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter((l) => !l.startsWith("trace --terms")) : [];
};
const count = (r: Repo, name: string): number => lines(r).filter((l) => l.startsWith(`${name} `)).length;

const FIX = { writes: { "README.md": "# demo\nfixed\n" } };

/** A task run up to the measurement; `gate` answers the card if there is one. */
const startTask = async (r: Repo, gate?: string[]): Promise<number> => {
  r.script([impl(FIX)]);
  return startRun({ ...r.opts(gate ? { gate } : {}), mode: "task", description: DESC });
};

describe("measure2 AC-8: a measurement that cannot run stops without a card", () => {
  it("measure2 AC-8: health exiting 2 exits 1 with next kept at gate:measure; the message names the script and its output", async () => {
    const r = stubbed({ health: 'echo "health: jq is missing"; exit 2' });
    expect(await startTask(r, ["a"]), text(r)).toBe(1);
    const run = r.run();
    expect(run.next).toBe("gate:measure");
    expect(run.card ?? null).toBeNull();
    expect(run.measures).toBeUndefined();
    expect(run.gates.some((g) => g.gate === "gate:measure")).toBe(false);
    const t = text(r);
    expect(t).toContain(".claude/bin/health");
    expect(t).toContain("health: jq is missing");
    expect(t).not.toContain("━━ Measure:");
  });

  it("measure2 AC-8: trace exiting 2 exits 1 with next kept, names trace and shows its output, no card", async () => {
    const r = stubbed({ trace: 'echo "trace: no spec for B1"; exit 2' });
    await toPlanApprove(r, [plan(), ...twoTasksDone()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(1);
    const run = r.run();
    expect(run.next).toBe("gate:measure");
    expect(run.card ?? null).toBeNull();
    expect(run.measures).toBeUndefined();
    expect(text(r)).toContain(".claude/bin/trace");
    expect(text(r)).toContain("trace: no spec for B1");
  });

  it("measure2 AC-8 (m1): a missing .claude/bin/health says to run agent-stack update", async () => {
    const r = stubbed();
    rmSync(join(r.dir, ".claude/bin/health"));
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: drop health");
    expect(await startTask(r, ["a"]), text(r)).toBe(1);
    expect(r.run().next).toBe("gate:measure");
    expect(r.run().card ?? null).toBeNull();
    expect(text(r)).toContain("The harness has no .claude/bin/health: run agent-stack update, then commit .claude/.");
  });

  it("measure2 AC-8 (m1): a missing .claude/bin/trace names trace", async () => {
    // The spec step runs trace --terms, so trace goes away only once T2 made bye.txt (the test command removes it).
    const r = stubbed({ test: "if [ -f bye.txt ]; then rm -f .claude/bin/trace; fi" });
    await toPlanApprove(r, [plan(), ...twoTasksDone()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(1);
    expect(r.run().next).toBe("gate:measure");
    expect(text(r)).toContain("The harness has no .claude/bin/trace: run agent-stack update, then commit .claude/.");
  });

  it("measure2 AC-8 (m5): a measurement that times out stops as a check timeout does", async () => {
    const r = stubbed({ health: "sleep 5", run: { checkTimeoutMin: 0.01 } });
    expect(await startTask(r, ["a"]), text(r)).toBe(1);
    const run = r.run();
    expect(run.next).toBe("gate:measure");
    expect(run.card ?? null).toBeNull();
    expect(run.measures).toBeUndefined();
    expect(text(r)).toMatch(/timed out after .*checkTimeoutMin/);
  });

  it("measure2 AC-8: cannot-run after a red measurement shows no card, later ones do not run, a resume runs all again", async () => {
    // Red only once T2 made bye.txt, so the base-check stays green.
    const r = stubbed({ test: "if [ -f bye.txt ]; then exit 1; fi", health: 'echo "health: broken"; exit 2' });
    await toPlanApprove(r, [plan(), ...twoTasksDone()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(1);
    let run = r.run();
    expect(run.next).toBe("gate:measure");
    expect(run.card ?? null).toBeNull();
    expect(run.measures).toBeUndefined();
    expect(count(r, "trace")).toBe(0);
    const tests = count(r, "tests");
    // The human fixes health; the resume runs the measurements from the start.
    write(r.dir, ".claude/bin/health", logged("health", "exit 0"));
    chmodSync(join(r.dir, ".claude/bin/health"), 0o755);
    expect(await resumeRun({ ...r.opts({ gate: ["c"] }) }), text(r)).toBe(0);
    run = r.run();
    expect(count(r, "tests")).toBe(tests + 1);
    expect(run.gates.at(-1)?.decision).toBe("cancel");
    expect(count(r, "health")).toBe(2);
    expect(count(r, "trace")).toBe(1);
    // Tests are still red, so the card now shows.
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:measure", decision: "cancel" });
  });
});

describe("measure2 AC-10: a refused command, an empty test command, a test command's exit 2", () => {
  it("measure2 AC-10: a refused measurement stops at gate:limit refused-command; r returns to gate:measure", async () => {
    const r = stubbed({ run: { allowedCommands: LIST.filter((c) => c !== ".claude/bin/health") } });
    expect(await startTask(r), text(r)).toBe(3);
    let run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("refused-command");
    expect(run.returnTo).toBe("gate:measure");
    expect(run.refused?.cmd).toBe(".claude/bin/health");
    expect(count(r, "health")).toBe(0);
    // The human adds the command to the list, then answers r.
    patchGates(r.dir, { run: { allowedCommands: LIST } });
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) }), text(r)).toBe(3);
    run = r.run();
    expect(run.gates.some((g) => g.gate === "gate:limit" && g.decision === "retry")).toBe(true);
    expect(run.next).toBe("gate:accept");
    expect(count(r, "health")).toBe(1);
  });

  it("measure2 AC-10: r with the command still refused returns to gate:measure, which stops at gate:limit again", async () => {
    const r = stubbed({ run: { allowedCommands: LIST.filter((c) => c !== ".claude/bin/health") } });
    expect(await startTask(r), text(r)).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.gates.filter((g) => g.gate === "gate:limit" && g.decision === "retry").length).toBe(1);
    expect(run.next).toBe("gate:limit");
    expect(run.returnTo).toBe("gate:measure");
  });

  it("measure2 AC-10 (m7): an empty commands.test is skipped and shown as skipped, never red", async () => {
    const r = stubbed({ emptyTest: true });
    expect(await startTask(r), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:accept");
    expect(run.measures?.results[0]).toMatchObject({ name: "tests", skipped: true });
    expect(run.card?.facts ?? []).toContain("Full tests: skipped (commands.test is empty)");
    expect(count(r, "tests")).toBe(0);
  });

  it("measure2 AC-10 (m6): a test command exiting 2 is red at gate:measure, not a cannot-run stop", async () => {
    // Q1 (0.6.8): gate:measure skips a tree the task's check found green, so a commit after the check makes a new
    // tree, and on it the test command exits 2 at the measurement.
    const r = stubbed({ test: 'if [ -f red.flag ]; then echo "tests: boom"; exit 2; fi' });
    expect(await startTask(r), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    write(r.dir, "red.flag", "red\n");
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "-m", "chore: red flag");
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:measure");
    expect(run.card?.gate).toBe("measure");
    expect(run.card?.facts ?? []).toContain(`Full tests: ${TEST_CMD} → 2 RED`);
  });
});
