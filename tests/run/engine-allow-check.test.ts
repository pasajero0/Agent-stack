/**
 * allow1: a stop at a check. driverCheck checks each command with .claude/bin/allowed before it runs, and for
 * `.claude/bin/verify` also the verify of each task it will run; a refusal (or verify exiting 3) stops the run at
 * gate:limit `refused-command` (AC-10). `r` there reads gates.json and subtasks.json again and counts no attempt (AC-11);
 * a broken check exits 1 with `next` kept (AC-5). Spec: docs/specs/allow1/SPEC.md, Contract "The driver".
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { cleanupProjects, git, patchGates, write } from "../hooks/fixture.js";
import { cancelRun, resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { transition } from "../../src/run/core/rules/transitions.js";
import type { Prompter } from "../../src/run/adapters/run/gate.js";
import { DESC, impl, makeFakeExecutable, repo, review, text, type Repo } from "./engine-fixture.js";
import { clarify, OLD_TASKS_PATH, plan, scout, spec, TASK_DESC, TASKS_PATH, tasksJson, toPlanApprove, TWO_TASKS, twoTasksDone } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const DEFAULT_LIST = "true · test · grep · .claude/bin/verify · .claude/bin/trace · .claude/bin/health";
const TO_GO_ON = "To go on: change the command (subtasks.json or commands.* in gates.json) or add an entry to run.allowedCommands, by hand; then retry.";

/** Commits every change of the work tree, so a step that needs a clean tree runs. */
function commitAll(r: Repo, msg: string): void {
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", msg);
}

/** Writes an executable script into the repo and commits it. */
function script(r: Repo, path: string, body: string): void {
  write(r.dir, path, `#!/bin/sh\n${body}\n`);
  chmodSync(join(r.dir, path), 0o755);
  commitAll(r, `chore: ${path}`);
}

/** A prompter that answers by the prompt it is asked: a function per prompt, null for any other. */
function byPrompt(answers: Record<string, () => string | null>): Prompter {
  return { ask: async (q) => answers[q]?.() ?? null, close: () => {} };
}

/** The T1 verify of the plan replaced by `verify`, T2 as in TWO_TASKS. */
const tasksWith = (verify: string): string => tasksJson([{ ...TWO_TASKS[0]!, verify }, TWO_TASKS[1]!]);

const factsOf = (r: Repo): string[] => r.run().card?.facts ?? [];

describe("allow1: a refused command at a check stops at gate:limit", () => {
  it("allow1 AC-10: a task verify changed in subtasks.json after approve stops at checks:T1; nothing is run", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), impl({ writes: { "hello.txt": "hello\n", [TASKS_PATH]: tasksWith("npx foo") } })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("refused-command");
    expect(run.returnTo).toBe("checks:T1");
    expect(run.refused).toEqual({ what: "T1 verify", cmd: "npx foo", why: "a refused command (npx): npx foo" });
    const t1 = run.tasks.find((t) => t.id === "T1");
    expect(t1?.attempts).toBe(1);
    expect(t1?.checks).toEqual([]);
    // Never run, so verify wrote no log line for it.
    const log = join(r.dir, ".claude/tmp/B1/verify.log");
    expect(existsSync(log) ? readFileSync(log, "utf8") : "").not.toContain("npx foo");
    expect(r.logged().length).toBe(5);
    // The card.
    const facts = factsOf(r);
    expect(facts).toContain("Stopped before checks:T1.");
    expect(facts).toContain("Refused: T1 verify: npx foo");
    expect(facts).toContain("Why: a refused command (npx): npx foo");
    expect(facts).toContain(`Allowed (default): ${DEFAULT_LIST}`);
    expect(facts).toContain(TO_GO_ON);
    expect(r.run().card?.prompts[0]?.answers.map((a) => a.key)).toEqual(["r", "c"]);
    expect(text(r)).toContain("Refused: T1 verify: npx foo");
  });

  it("ADR 0015: in a stage with only the old plan file, the refused-command card and the implement prompt name that file", async () => {
    const r = repo();
    const old = basename(OLD_TASKS_PATH);
    await toPlanApprove(r, [plan(), impl({ writes: { "hello.txt": "hello\n", [OLD_TASKS_PATH]: tasksWith("npx foo") } })]);
    renameSync(join(r.dir, TASKS_PATH), join(r.dir, OLD_TASKS_PATH));
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(r.run().limitReason).toBe("refused-command");
    expect(factsOf(r)).toContain(TO_GO_ON.replace(basename(TASKS_PATH), old));
    expect(r.run().card?.prompts[0]?.answers[0]?.label).toBe(`retry (gates.json and ${old} are read again; no attempt is counted)`);
    expect(r.logged()[4]?.prompt).toContain(`branch or edit ${old}.`);
  });

  it("allow1 AC-10: a task verify changed after approve stops at implement:T1 before the implement call", async () => {
    const r = repo({ test: "bash swap.sh", run: { allowedCommands: ["bash swap.sh", "true", "test", ".claude/bin/verify", ".claude/bin/trace"] } });
    // base-check runs after the approve: it rewrites T1's verify, as a hand edit would.
    script(r, "swap.sh", "sed -i.bak 's/test -f hello.txt/npx foo/' .claude/tmp/B1/subtasks.json");
    await toPlanApprove(r, [plan()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.returnTo).toBe("implement:T1");
    expect(run.refused).toEqual({ what: "T1 verify", cmd: "npx foo", why: "a refused command (npx): npx foo" });
    // scout, clarify, spec, plan: no implement call.
    expect(r.logged().length).toBe(4);
    const t1 = run.tasks.find((t) => t.id === "T1");
    expect(t1?.attempts).toBe(0);
    expect(t1?.taskBase).toBeNull();
    expect(factsOf(r)).toContain("Allowed (.claude/gates.json → run.allowedCommands): bash swap.sh · true · test · .claude/bin/verify · .claude/bin/trace");
  });

  it("allow1 AC-10: a list narrowed while gate:plan-approve waits refuses commands.test at base-check", async () => {
    const r = repo();
    await toPlanApprove(r, [plan()]);
    let narrowed = false;
    const p = byPrompt({
      "plan> ": () => {
        if (!narrowed) {
          patchGates(r.dir, { run: { allowedCommands: ["test", ".claude/bin/verify", ".claude/bin/trace"] } });
          commitAll(r, "chore: narrow the list");
          narrowed = true;
        }
        return "a";
      },
    });
    expect(await resumeRun({ ...r.opts(), prompter: p }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.returnTo).toBe("base-check");
    expect(run.refused).toEqual({ what: "commands.test", cmd: "true", why: "not on the list: true" });
    expect(factsOf(r)).toContain("Allowed (.claude/gates.json → run.allowedCommands): test · .claude/bin/verify · .claude/bin/trace");
    expect(factsOf(r)).toContain("Stopped before base-check.");
  });

  it("allow1 AC-10: a final verify refused by the list stops at gate:measure", async () => {
    // `verify subtask-1` is the driver's own command at the start check; T1 and T2 are the plan's sub-tasks.
    const list = ["true", "test", ".claude/bin/verify subtask-1", ".claude/bin/verify T1", ".claude/bin/verify T2", ".claude/bin/verify --dry", ".claude/bin/trace"];
    const r = repo({ run: { allowedCommands: list } });
    await toPlanApprove(r, [plan(), ...twoTasksDone()]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.returnTo).toBe("gate:measure");
    expect(run.refused).toEqual({ what: "final verify", cmd: ".claude/bin/verify", why: "not on the list: .claude/bin/verify" });
    expect(run.tasks.map((t) => t.commit !== null)).toEqual([true, true]);
  });

  it("allow1 AC-10: the spec step's trace refused stops at spec; a retry runs the spec step again and stops again", async () => {
    const r = repo({ run: { allowedCommands: ["true", "test", ".claude/bin/verify", ".claude/bin/trace --terms x"] } });
    r.script([scout(), clarify(), spec(), spec()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    let run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.returnTo).toBe("spec");
    expect(run.refused).toEqual({ what: "trace", cmd: ".claude/bin/trace --terms B1", why: "not on the list: .claude/bin/trace --terms B1" });
    expect(r.logged().length).toBe(3);
    // A command still refused stops there again: the spec role ran once more.
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) }), text(r)).toBe(3);
    run = r.run();
    expect(r.logged().length).toBe(4);
    expect(run.next).toBe("gate:limit");
    expect(run.returnTo).toBe("spec");
    expect(run.refused?.what).toBe("trace");
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:limit", decision: "retry", reason: "refused-command" });
  });

  it("allow1 AC-10: an expanded lint command for a file whose name holds ' is refused (backslash)", async () => {
    const r = repo({ test: "true", lint: "test -f {file}", extra: { lintMatch: ["*.md"] } });
    // Two quotes in the name: the quoting `'\''` then pairs up, so the backslash is the reason. With one quote the
    // matcher's earlier rule, `a quote without its pair`, refuses it first (Contract, Matching step 1 order).
    r.script([impl({ writes: { "a'b'.md": "x\n" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.returnTo).toBe("checks:task-1");
    const cmd = "test -f './a'\\''b'\\''.md'";
    expect(run.refused).toEqual({ what: "commands.lint", cmd, why: `a backslash outside single quotes: ${cmd}` });
    expect(run.tasks[0]?.attempts).toBe(1);
  });

  it("allow1 AC-10: verify exiting 3 is a refusal: no rerun, the stop names the refused task", async () => {
    const r = repo();
    script(
      r,
      ".claude/bin/verify",
      [
        'echo "$*" >> .git/verify-calls',
        '[ "$1" = "--dry" ] && exit 1',
        'echo "FAIL T1 — verify command refused by the allow list (not on the list: pnpm foo): pnpm foo"',
        "exit 3",
      ].join("\n")
    );
    await toPlanApprove(r, [plan(), impl({ writes: { "hello.txt": "hello\n" } })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.returnTo).toBe("checks:T1");
    expect(run.refused).toEqual({ what: "T1 verify", cmd: "pnpm foo", why: "not on the list: pnpm foo" });
    expect(readFileSync(join(r.dir, ".git/verify-calls"), "utf8")).toBe("--dry T1\n--dry T2\n--dry T1\n--dry T2\n--dry T1\nT1\n");
    expect(run.tasks.find((t) => t.id === "T1")?.attempts).toBe(1);
  });

  it("allow1 AC-10: base-check → limit and gate:accept → limit are rows of the table", () => {
    expect(transition("base-check", { type: "limit" }, null).next).toBe("gate:limit");
    expect(transition("gate:accept", { type: "limit" }, null).next).toBe("gate:limit");
  });
});

describe("allow1: the answers at gate:limit refused-command", () => {
  it("allow1 AC-11: r reads subtasks.json again and counts no attempt; still refused stops again; fixed goes on", async () => {
    const r = repo();
    await toPlanApprove(r, [
      plan(),
      impl({ writes: { "hello.txt": "hello\n", [TASKS_PATH]: tasksWith("npx foo") } }),
      review(),
      impl({ writes: { "bye.txt": "bye\n" }, subject: "Add the bye file" }),
      review(),
    ]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(r.run().returnTo).toBe("checks:T1");

    // Still refused: the same stop again, no attempt counted, no call made.
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) }), text(r)).toBe(3);
    let run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.returnTo).toBe("checks:T1");
    expect(run.refused?.cmd).toBe("npx foo");
    expect(run.tasks.find((t) => t.id === "T1")?.attempts).toBe(1);
    expect(r.logged().length).toBe(5);

    // The human fixes subtasks.json by hand: the retry reads it again and goes on.
    writeFileSync(join(r.dir, TASKS_PATH), tasksWith("test -f hello.txt"));
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) }), text(r)).toBe(3);
    run = r.run();
    expect(run.next).toBe("gate:accept");
    expect("refused" in run).toBe(false);
    expect(run.limitReason).toBeNull();
    expect(run.tasks.find((t) => t.id === "T1")?.attempts).toBe(1);
    const retries = run.gates.filter((g) => g.gate === "gate:limit");
    expect(retries.map((g) => [g.decision, g.reason, g.comment])).toEqual([
      ["retry", "refused-command", null],
      ["retry", "refused-command", null],
    ]);
  });

  it("allow1 AC-11: r loads gates.json again: a commands.test changed while the gate waits is run", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), impl({ status: "BLOCKED", report: "stop here" })]);
    let narrowed = false;
    let fixed = false;
    const p = byPrompt({
      "plan> ": () => {
        if (!narrowed) {
          patchGates(r.dir, { run: { allowedCommands: ["test", ".claude/bin/verify", ".claude/bin/trace"] } });
          commitAll(r, "chore: narrow the list");
          narrowed = true;
        }
        return "a";
      },
      "limit> ": () => {
        if (fixed) return null;
        fixed = true;
        patchGates(r.dir, { commands: { test: "test -d .", lint: "" } });
        commitAll(r, "chore: another test command");
        return "r";
      },
    });
    expect(await resumeRun({ ...r.opts(), prompter: p }), text(r)).toBe(3);
    const run = r.run();
    // base-check passed with the new command; T1's implement then reported BLOCKED.
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("blocked");
    expect("refused" in run).toBe(false);
    expect(run.gates.filter((g) => g.gate === "gate:limit").map((g) => g.reason)).toEqual(["refused-command"]);
  });

  it("allow1 AC-11: a gates.json that cannot be loaded at r exits 1 with next kept", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), impl({ writes: { "hello.txt": "hello\n", [TASKS_PATH]: tasksWith("npx foo") } })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    let asked = false;
    const p = byPrompt({
      "limit> ": () => {
        if (asked) return null;
        asked = true;
        writeFileSync(join(r.dir, ".claude/gates.json"), "{ not json");
        return "r";
      },
    });
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), prompter: p })).toBe(1);
    expect(text(r)).toContain("Cannot read");
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.refused?.cmd).toBe("npx foo");
    expect(run.gates.filter((g) => g.gate === "gate:limit")).toEqual([]);
  });

  it("allow1 AC-11: c at the gate removes refused; run --cancel removes it too", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), impl({ writes: { "hello.txt": "hello\n", [TASKS_PATH]: tasksWith("npx foo") } })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: ["c"] }) }), text(r)).toBe(0);
    expect(r.run().status).toBe("cancelled");
    expect("refused" in r.run()).toBe(false);

    const q = repo();
    await toPlanApprove(q, [plan(), impl({ writes: { "hello.txt": "hello\n", [TASKS_PATH]: tasksWith("npx foo") } })]);
    expect(await resumeRun({ ...q.opts({ gate: ["a"] }) }), text(q)).toBe(3);
    expect(q.run().refused).toBeDefined();
    expect(await cancelRun({ ...q.opts() })).toBe(0);
    expect("refused" in q.run()).toBe(false);
  });
});

describe("allow1: a broken allow list check during a run", () => {
  /** .claude/bin/allowed passes its first call (the start check) and then does `then`. */
  function failsAfterStart(r: Repo, then: string): void {
    git(r.dir, "config", "core.fileMode", "false");
    script(r, ".claude/bin/allowed", ['n=$(cat .git/allowed-count 2>/dev/null || echo 0)', "n=$((n + 1))", 'echo "$n" > .git/allowed-count', '[ "$n" -le 1 ] && exit 0', then].join("\n"));
  }

  const startTask = (r: Repo) => startRun({ ...r.opts(), mode: "task", description: DESC });
  const failed = (r: Repo, why: string): string => `The allow list check failed: ${why}. Fix it, then agent-stack run --resume ${r.run().id}.`;

  it("allow1 AC-5: allowed exiting 2 at base-check exits 1 with its line, keeps next and prints the resume hint", async () => {
    const r = repo();
    failsAfterStart(r, 'echo "allowed: jq not found" >&2\nexit 2');
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toContain(failed(r, "allowed: jq not found"));
    expect(r.run().next).toBe("base-check");
    expect(r.logged()).toEqual([]);
  });

  it("allow1 AC-5: allowed exiting with another code at base-check exits 1", async () => {
    const r = repo();
    failsAfterStart(r, "exit 7");
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toContain(failed(r, ".claude/bin/allowed exited 7"));
    expect(r.run().next).toBe("base-check");
  });

  it("allow1 AC-5: allowed that does not start at base-check exits 1", async () => {
    const r = repo();
    // The first call takes away its own run permission, so the second does not start.
    failsAfterStart(r, "exit 0");
    const body = readFileSync(join(r.dir, ".claude/bin/allowed"), "utf8").replace("[ \"$n\" -le 1 ] && exit 0", '[ "$n" -le 1 ] && chmod 644 "$0" && exit 0');
    writeFileSync(join(r.dir, ".claude/bin/allowed"), body);
    commitAll(r, "chore: stub");
    expect(await startTask(r)).toBe(1);
    expect(text(r)).toMatch(/The allow list check failed: \.claude\/bin\/allowed did not start \(.+\)\. Fix it, then agent-stack run --resume r-\S+\./);
    expect(r.run().next).toBe("base-check");
  });

  it("allow1 AC-5: allowed --list failing at the gate:limit card exits 1 with next kept", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), impl({ writes: { "hello.txt": "hello\n", [TASKS_PATH]: tasksWith("npx foo") } })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    // Not committed: T1's edits are in the tree, and gate:limit needs no clean tree.
    write(r.dir, ".claude/bin/allowed", '#!/bin/sh\n[ "$1" = "--list" ] && { echo "allowed: jq not found" >&2; exit 2; }\nexit 0\n');
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) })).toBe(1);
    expect(text(r)).toContain(failed(r, "allowed: jq not found"));
    expect(r.run().next).toBe("gate:limit");
    expect(r.run().refused?.cmd).toBe("npx foo");
  });
});
