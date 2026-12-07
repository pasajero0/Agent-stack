/**
 * measure2: the answers at gate:measure. `f <text>` sends the result back as fix task F<k>; `a <reason>` accepts the red
 * result and goes to gate:accept; a blank reason, a bare `f` and an unknown answer are not applied.
 * Spec: docs/specs/measure2/SPEC.md, AC-4, AC-5, AC-7.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import { fixComment } from "../../src/run/engine/gates/common.js";
import { overLimitFiles } from "../../src/run/engine/gates/measure.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const TEST_CMD = "bash .git/test.sh";
const LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health", TEST_CMD];
const OVER = "  over limit: big.txt base new now 500 limit 400 broken";

/** A quick-mode repo whose health is red until README.md says "second". */
function redRepo(): Repo {
  const r = repo({ test: TEST_CMD, run: { allowedCommands: LIST } });
  write(r.dir, ".git/test.sh", "#!/usr/bin/env bash\nexit 0\n");
  const health = `#!/usr/bin/env bash\ngrep -q second README.md && exit 0\necho "${OVER}"\nexit 1\n`;
  for (const [name, body] of [["health", health], ["trace", "#!/usr/bin/env bash\nexit 0\n"]] as const) {
    write(r.dir, `.claude/bin/${name}`, body);
    chmodSync(join(r.dir, `.claude/bin/${name}`), 0o755);
  }
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "chore: measurement stubs");
  return r;
}

/** A run stopped at gate:measure with one red line (Health). */
async function stopped(...more: ReturnType<typeof impl>[]): Promise<Repo> {
  const r = redRepo();
  // The fake script is consumed in order across invocations: Q1 first, then what the test adds.
  r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } }), ...more]);
  expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:measure");
  return r;
}

describe("measure2: the answers at gate:measure", () => {
  it("measure2 AC-4: f <text> records a fix, adds F1 with the text, the red line and its tail, and the run measures again", async () => {
    // Q1: a fix task from gate:measure keeps its own route (the quick cell, sonnet), not the retry route.
    const r = await stopped(impl({ writes: { "README.md": "# demo\nsecond\n" } }));
    expect(await resumeRun({ ...r.opts({ gate: ["f make it second"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:measure", decision: "fix", comment: "make it second" });
    const f1 = run.tasks.find((t) => t.id === "fix-1");
    expect(f1?.lastFeedback).toContain("The human sent the result back at gate:measure: make it second");
    expect(f1?.lastFeedback).toContain("Health: .claude/bin/health → 1 RED");
    expect(f1?.lastFeedback).toContain(OVER);
    expect(f1?.commit).not.toBeNull();
    // F1 is committed, gate:measure ran again on the new tree (green), and the run is at gate:accept.
    expect(run.steps.filter((s) => s.step === "gate:measure").length).toBe(2);
    expect(run.next).toBe("gate:accept");
  });

  it("measure2 AC-4: F<k> is one sequence over gate:measure fix and gate:accept reject records, in gates-list order", async () => {
    const r = await stopped();
    const run = r.run();
    const at = "2026-01-01T00:00:00.000Z";
    const gates = [
      { gate: "gate:accept", at, decision: "reject", comment: "first" },
      { gate: "gate:measure", at, decision: "fix", comment: "second" },
      { gate: "gate:measure", at, decision: "accept", comment: "not a fix" },
      { gate: "gate:accept", at, decision: "reject", comment: "third" },
    ];
    const both = { ...run, gates };
    expect([1, 2, 3].map((k) => fixComment(both, `fix-${k}`))).toEqual(["first", "second", "third"]);
  });

  it("measure2 AC-5: a <reason> records an accept with a trimmed, one-line reason and the accept card shows it and the red line", async () => {
    const r = await stopped();
    expect(await resumeRun({ ...r.opts({ gate: ["a   the limit is known  "] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:measure", decision: "accept", comment: "the limit is known" });
    expect(run.next).toBe("gate:accept");
    const facts = run.card?.facts ?? [];
    expect(facts).toContain("Health: .claude/bin/health → 1 RED");
    expect(facts).toContain("Accepted at gate:measure: the limit is known");
  });

  it("Q1 AC-1: the same red health after a fix task keeps the accepted answer, records it, and does not stop again", async () => {
    // Q1: a fix task from gate:accept keeps its own route (the quick cell, sonnet), not the retry route.
    const r = await stopped(impl({ writes: { "other.txt": "x\n" } }));
    expect(await resumeRun({ ...r.opts({ gate: ["a the limit is known"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    expect(await resumeRun({ ...r.opts({ gate: ["r change other.txt"] }) }), text(r)).toBe(3);
    const run = r.run();
    // The fix task changed the tree; health is red with the same file and line count; no second question.
    expect(run.tasks.some((t) => t.id === "fix-1")).toBe(true);
    expect(run.next).toBe("gate:accept");
    const accepts = run.gates.filter((g) => g.gate === "gate:measure" && g.decision === "accept");
    expect(accepts.map((g) => g.comment)).toEqual(["the limit is known", "the limit is known"]);
    expect(run.gates.some((g) => g.gate === "gate:measure" && g.decision === "fix")).toBe(false);
    expect(text(r)).toContain("the same files are over the limit with the same line counts");
  });

  it("Q1 AC-1: a hand edit after the accept shows the gate:measure card again, even with the same red health", async () => {
    const r = await stopped();
    expect(await resumeRun({ ...r.opts({ gate: ["a the limit is known"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    // A hand edit, committed by the human while gate:accept waits: a commit that is not a fix task's.
    write(r.dir, "notes.txt", "hand edit\n");
    git(r.dir, "add", "notes.txt");
    git(r.dir, "commit", "-q", "-m", "docs: hand notes");
    // Health is red with the same file and line count, but the tree changed by hand: the card is shown again, and
    // v04 AC-68 refuses the --answer given for the earlier card.
    expect(await resumeRun({ ...r.opts(), answers: ["a the limit is known"] }), text(r)).toBe(1);
    const run = r.run();
    expect(run.next).toBe("gate:measure");
    expect(run.card?.gate).toBe("measure");
    const accepts = run.gates.filter((g) => g.gate === "gate:measure" && g.decision === "accept");
    expect(accepts.map((g) => g.comment)).toEqual(["the limit is known"]);
    expect(text(r)).not.toContain("the same files are over the limit with the same line counts");
  });

  it("Q1 AC-1: overLimitFiles reads the file and the line count of each over-limit line, sorted", () => {
    const tail = ["  maxFileLines  450", "  over limit: src/b.ts base 300 now 450 limit 400 broken", "  over limit: src/a.ts base new now 500 limit 400 broken"].join("\r\n");
    expect(overLimitFiles(tail)).toEqual(["src/a.ts:500", "src/b.ts:450"]);
    expect(overLimitFiles("  over limit: src/a.ts base new now 501 limit 400 broken")).not.toEqual(["src/a.ts:500"]);
    expect(overLimitFiles("nothing here")).toEqual([]);
  });

  it("Q1 AC-2: GateChanged at gate:measure keeps the steps, so the measure work entry of the new source stays", async () => {
    const r = await stopped();
    const measures = (): number => r.run().steps.filter((s) => s.step === "measure").length;
    const before = measures();
    // A hand edit while the gate waits: the source changes, the answer is refused, the new measurements stay.
    write(r.dir, "notes.txt", "hand edit\n");
    expect(await resumeRun({ ...r.opts(), answers: ["a the limit is known"] }), text(r)).toBe(1);
    const run = r.run();
    expect(run.gates.some((g) => g.gate === "gate:measure" && g.decision === "accept")).toBe(false);
    expect(run.next).toBe("gate:measure");
    expect(measures()).toBe(before + 1);
  });

  it("measure2 AC-7: a blank reason is refused, nothing is recorded, the gate keeps waiting", async () => {
    const r = await stopped();
    const before = r.run().gates.length;
    for (const answer of ["a", "a    "]) {
      // The gate asks again; with no answer left the run keeps waiting.
      expect(await resumeRun({ ...r.opts({ gate: [answer] }) }), text(r)).toBe(3);
      expect(text(r)).toContain("Give a reason after a");
      const run = r.run();
      expect(run.gates.length).toBe(before);
      expect(run.next).toBe("gate:measure");
      expect(run.tasks.some((t) => t.id === "fix-1")).toBe(false);
    }
  });

  it("measure2 AC-7: f with no text asks for the text and records nothing", async () => {
    const r = await stopped();
    const before = r.run().gates.length;
    expect(await resumeRun({ ...r.opts({ gate: ["f"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.gates.length).toBe(before);
    expect(run.next).toBe("gate:measure");
    expect(run.tasks.some((t) => t.id === "fix-1")).toBe(false);
  });

  it("measure2 AC-7: an unknown answer prints the answer list and records nothing", async () => {
    const r = await stopped();
    const before = r.run().gates.length;
    expect(await resumeRun({ ...r.opts({ gate: ["x"] }) }), text(r)).toBe(3);
    expect(text(r)).toContain("Answer f (fix, then a text), a (accept, then a reason) or c (cancel).");
    expect(r.run().gates.length).toBe(before);
  });
});
