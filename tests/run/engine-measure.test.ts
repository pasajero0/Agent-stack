/**
 * measure2: after the last commit or deferral the driver measures the branch at gate:measure: the final check of the
 * mode, then commands.test, .claude/bin/health and (story mode) .claude/bin/trace <stage>. All green goes on to
 * gate:accept with no stop; a red one stops at gate:measure with one card. Spec: docs/specs/measure2/SPEC.md.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { transition } from "../../src/run/core/rules/transitions.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { toPlanApprove, plan, twoTasksDone } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TEST_CMD = "bash .git/test.sh";
const LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", TEST_CMD];
const LOG = ".git/measure.log";

/**
 * Each stub logs its name, its arguments and AGENT_STACK_RUN, then runs `body`. trace's `--terms` check of the spec
 * step is always green.
 */
const logged = (name: string, body: string): string =>
  `#!/usr/bin/env bash\necho "${name} $* run=\${AGENT_STACK_RUN:-none}" >> ${LOG}\n[ "\${1:-}" = "--terms" ] && exit 0\n${body}\n`;

/** The test command's log line: it never carries this run's id (an outer AGENT_STACK_RUN may pass through). */
const testsLine = (l: string | undefined, id: string): boolean => l !== undefined && l.startsWith("tests  run=") && !l.includes(id);

/** A repo whose test command, health and trace are logging stubs; every stub is committed. */
function measured(o: { test?: string; health?: string; trace?: string } = {}): Repo {
  const r = repo({ test: TEST_CMD, run: { allowedCommands: LIST } });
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

const log = (r: Repo): string[] => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
};

/** The log without trace's --terms calls of the spec step. */
const measureLog = (r: Repo): string[] => log(r).filter((l) => !l.startsWith("trace --terms"));

const facts = (r: Repo): string[] => r.run().card?.facts ?? [];

/** The index of the last output line that starts the check `cmd`. */
const started = (r: Repo, cmd: string): number => r.out.map((l) => l.endsWith(` · ${cmd}`)).lastIndexOf(true);

describe("measure2: the measurements before gate:accept", () => {
  it("measure2 AC-1: the last commit and the last deferral go to gate:measure", () => {
    expect(transition("commit:task-1", { type: "committed-last" }, null)).toEqual({ next: "gate:measure", status: "running" });
    expect(transition("gate:limit", { type: "deferred-last" }, null)).toEqual({ next: "gate:measure", status: "running" });
  });

  it("measure2 AC-1: a task run runs the test command again, then health with AGENT_STACK_RUN; the test command gets none", async () => {
    const r = measured();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    const run = r.run();
    const steps = run.steps.map((s) => s.step);
    expect(steps.indexOf("gate:measure")).toBeGreaterThan(steps.indexOf("commit:task-1"));
    expect(steps.indexOf("gate:accept")).toBeGreaterThan(steps.indexOf("gate:measure"));
    // base-check and Q1's check run the test command; Q1 (0.6.8): gate:measure does not run it again on the tree
    // Q1's check found green, and says so. No trace in a task run.
    const lines = measureLog(r);
    expect(lines.length).toBe(3);
    expect(lines.slice(0, 2).every((l) => testsLine(l, run.id)), lines.join("\n")).toBe(true);
    expect(lines[2]).toBe(`health  run=${run.id}`);
    expect(r.out).toContain("gate:measure: commands.test skipped; it already ran green on this tree in this run");
  });

  it("Q1: a skipped tests measurement counts as green and its line says it is from the last check", async () => {
    const r = measured();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    const tests = r.run().measures?.results.find((m) => m.name === "tests");
    expect(tests?.exit).toBe(0);
    expect(tests?.reused).toBe(true);
    expect(facts(r)).toContain(`Full tests: ${TEST_CMD} → 0 green, from the last check`);
  });

  it("measure2 AC-1: story mode runs the final check, then the test command, health and trace <stage>, in this order", async () => {
    const r = measured();
    await toPlanApprove(r, [plan(), ...twoTasksDone()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:accept");
    const order = [".claude/bin/verify", TEST_CMD, ".claude/bin/health", ".claude/bin/trace B1"].map((c) => started(r, c));
    expect(order.every((i) => i >= 0), text(r)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const last = measureLog(r).slice(-3);
    expect(testsLine(last[0], run.id), last.join("\n")).toBe(true);
    expect(last.slice(1)).toEqual([`health  run=${run.id}`, `trace B1 run=${run.id}`]);
  });

  it("measure2 AC-2: all green goes to gate:accept with no stop; the accept card shows each line; nothing runs again", async () => {
    const r = measured();
    await toPlanApprove(r, [plan(), ...twoTasksDone()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    let run = r.run();
    expect(run.next).toBe("gate:accept");
    expect(run.gates.some((g) => g.gate === "gate:measure")).toBe(false);
    expect(run.measures?.results.map((m) => [m.name, m.exit])).toEqual([["tests", 0], ["health", 0], ["trace", 0]]);
    expect(facts(r)).toEqual(
      expect.arrayContaining([`Full tests: ${TEST_CMD} → 0 green`, "Health: .claude/bin/health → 0 green", "Trace: .claude/bin/trace B1 → 0 green"])
    );
    const before = log(r).length;
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    run = r.run();
    expect(run.status).toBe("finished");
    expect(log(r).length).toBe(before);
  });

  it("measure2 AC-2: a task run shows Full tests and Health on the accept card, no Trace line", async () => {
    const r = measured();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    expect(facts(r)).toEqual(expect.arrayContaining([`Full tests: ${TEST_CMD} → 0 green, from the last check`, "Health: .claude/bin/health → 0 green"]));
    expect(facts(r).some((f) => f.startsWith("Trace:"))).toBe(false);
  });

  it("measure2 AC-3: a red test command while every verify passes runs the rest, then stops at gate:measure with one card", async () => {
    const r = measured({
      // Red only once T2 made bye.txt: base-check and every verify stay green.
      test: 'if [ -f bye.txt ]; then echo "FAIL tests/bye.test.ts > says bye"; exit 1; fi',
      health: 'echo "  maxFileLines       450    limit 400    BROKEN  src/big.ts"; echo "  over limit: src/big.ts base new now 450 limit 400 broken"; exit 1',
    });
    await toPlanApprove(r, [plan(), ...twoTasksDone()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:measure");
    expect(run.status).toBe("waiting");
    expect(run.tasks.every((t) => t.checks.every((c) => c.exit === 0))).toBe(true);
    // Every measurement ran, though the first was red.
    const last = measureLog(r).slice(-3);
    expect(testsLine(last[0], run.id), last.join("\n")).toBe(true);
    expect(last.slice(1)).toEqual([`health  run=${run.id}`, `trace B1 run=${run.id}`]);
    const card = run.card;
    expect(card?.gate).toBe("measure");
    expect(card?.title).toBe("Measure: B1 · 2 red");
    const f = card?.facts ?? [];
    const tests = f.indexOf(`Full tests: ${TEST_CMD} → 1 RED`);
    expect(tests).toBeGreaterThanOrEqual(0);
    expect(f[tests + 1]).toBe("FAIL tests/bye.test.ts > says bye");
    const health = f.indexOf("Health: .claude/bin/health → 1 RED");
    expect(health).toBeGreaterThan(tests);
    expect(f[health + 1]).toContain("over limit: src/big.ts base new now 450 limit 400 broken");
    expect(f).toContain("Trace: .claude/bin/trace B1 → 0 green");
    expect(card?.prompts[0]?.answers.map((a) => a.key)).toEqual(["f", "a", "c"]);
    // One card: gate:measure printed once.
    expect(r.out.filter((l) => l.includes("━━ Measure:")).length).toBe(1);
  });

  it("measure2 AC-3: a red trace shows its output tail; a task run names task in the title", async () => {
    const t = measured({ trace: 'echo "trace B1: 1/2 criteria have tests"; echo "  missing tests: AC-2"; exit 1' });
    await toPlanApprove(t, [plan(), ...twoTasksDone()]);
    expect(await resumeRun({ ...t.opts({ gate: ["a"] }) }), text(t)).toBe(3);
    expect(t.run().card?.title).toBe("Measure: B1 · 1 red");
    const f = facts(t);
    const trace = f.indexOf("Trace: .claude/bin/trace B1 → 1 RED");
    expect(trace).toBeGreaterThanOrEqual(0);
    expect(f[trace + 1]).toBe(`trace B1: 1/2 criteria have tests\n  missing tests: AC-2`);

    const q = measured({ health: 'echo "  over limit: big.txt base new now 500 limit 400 broken"; exit 1' });
    q.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...q.opts(), mode: "task", description: DESC }), text(q)).toBe(3);
    expect(q.run().next).toBe("gate:measure");
    expect(q.run().card?.title).toBe("Measure: task · 1 red");
  });

  it("measure2 AC-6: c at gate:measure records a gate:measure cancel and the run is cancelled", async () => {
    const r = measured({ health: 'echo "  over limit: big.txt base new now 500 limit 400 broken"; exit 1' });
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:measure");
    expect(await resumeRun({ ...r.opts({ gate: ["c"] }) }), text(r)).toBe(0);
    const run = r.run();
    expect(run.status).toBe("cancelled");
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:measure", decision: "cancel", comment: null });
    expect(text(r)).toContain(`Run ${run.id} cancelled.`);
  });
});
