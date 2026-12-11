/**
 * allow1: the plan gate and the plan prompt. gate:plan-approve checks each verify with .claude/bin/allowed: a refused
 * one is named under its task, and only reject and cancel are offered (AC-8); an `a` is not taken, an entry added
 * while the gate waits rebuilds the card, and a reject gives the plan role the refusals (AC-9). The plan role's prompt
 * holds the effective list and the rule (AC-13); a broken check at the plan step or card exits 1 (AC-5).
 * Spec: docs/specs/allow1/SPEC.md, Contract "gate:plan-approve card" and "The driver".
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, patchGates, write } from "../hooks/fixture.js";
import { resumeRun } from "../../src/run/flows/runner/index.js";
import { impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { mergeSpec, plan, prompter, toPlanApprove, toSpecMerge, type PlanSubtask } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const DEFAULT_LIST = ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health"];
const RULE = "write every verify from these commands only; no $, no backslash";
const NO_APPROVE = "This plan has refused verify commands: answer r (reject, then a comment) or c (cancel).";

/** T1's verify is refused by a fixed refusal; T2's is on the default list. */
const ONE_REFUSED: PlanSubtask[] = [
  { id: "T1", ac: ["AC-1"], desc: "create the hello file", verify: "npx foo" },
  { id: "T2", ac: ["AC-2"], desc: "create the bye file", verify: "test -f bye.txt" },
];

const factsOf = (r: Repo): string[] => r.run().card?.facts ?? [];
const planGates = (r: Repo): string[] => r.run().gates.filter((g) => g.gate === "gate:plan-approve").map((g) => g.decision);

/** Commits every change of the work tree, so a step that needs a clean tree runs. */
function commitAll(r: Repo, msg: string): void {
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", msg);
}

/** Replaces .claude/bin/allowed with a stub shell script and commits it (the plan step needs a clean tree). */
function stub(r: Repo, body: string): void {
  git(r.dir, "config", "core.fileMode", "false");
  write(r.dir, ".claude/bin/allowed", `#!/bin/sh\n${body}\n`);
  chmodSync(join(r.dir, ".claude/bin/allowed"), 0o755);
  commitAll(r, "chore: stub allowed");
}

const failed = (r: Repo, why: string): string => `The allow list check failed: ${why}. Fix it, then agent-stack run --resume ${r.run().id}.`;

describe("allow1: gate:plan-approve with a refused verify", () => {
  it("allow1 AC-8: each refused task has its refusal under it; one fact counts them; only r and c are offered", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: ONE_REFUSED })]);
    const facts = factsOf(r);
    const i = facts.findIndex((f) => f.trim() === "verify: npx foo");
    expect(i).toBeGreaterThan(0);
    expect(facts[i - 1]).toMatch(/^T1 /);
    expect(facts[i + 1]?.trim()).toBe("refused: a refused command (npx): npx foo");
    // T2's verify is allowed: no refusal under it.
    const j = facts.findIndex((f) => f.trim() === "verify: test -f bye.txt");
    expect(facts[j + 1] ?? "").not.toContain("refused:");
    expect(facts.filter((f) => f.trim().startsWith("refused:")).length).toBe(1);
    expect(facts).toContain("1 verify command(s) are refused by the allow list; the plan cannot be approved.");
    expect(r.run().card?.prompts[0]?.answers.map((a) => a.key)).toEqual(["r", "c"]);
    expect(text(r)).toContain("refused: a refused command (npx): npx foo");
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("allow1 AC-8: two refused tasks are both named with their own refusal", async () => {
    const r = repo();
    const tasks: PlanSubtask[] = [
      { id: "T1", ac: ["AC-1"], desc: "create the hello file", verify: "npx foo" },
      { id: "T2", ac: ["AC-2"], desc: "create the bye file", verify: "ls bye.txt" },
    ];
    await toPlanApprove(r, [plan({ tasks })]);
    const facts = factsOf(r);
    const refused = facts.filter((f) => f.trim().startsWith("refused:")).map((f) => f.trim());
    expect(refused).toEqual(["refused: a refused command (npx): npx foo", "refused: not on the list: ls bye.txt"]);
    expect(facts).toContain("2 verify command(s) are refused by the allow list; the plan cannot be approved.");
  });

  it("allow1 AC-8: a plan with no refused verify keeps a, r and c and has no refusal fact", async () => {
    const r = repo();
    await toPlanApprove(r, [plan()]);
    expect(factsOf(r).some((f) => f.includes("refused"))).toBe(false);
    expect(r.run().card?.prompts[0]?.answers.map((a) => a.key)).toEqual(["a", "r", "c"]);
  });

  it("allow1 AC-9: a at a terminal prints why and records no approve; the gate asks again", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: ONE_REFUSED })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "c"] }) }), text(r)).toBe(0);
    expect(text(r)).toContain(NO_APPROVE);
    expect(planGates(r)).toEqual(["cancel"]);
    expect(r.run().status).toBe("cancelled");
  });

  it("allow1 AC-9: under --answer, a is refused as an invalid answer; the run keeps waiting", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: ONE_REFUSED })]);
    expect(await resumeRun({ ...r.opts(), answers: ["a"] })).toBe(1);
    expect(text(r)).toContain(NO_APPROVE);
    expect(text(r)).toContain("nothing was applied");
    const run = r.run();
    expect(run.next).toBe("gate:plan-approve");
    expect(run.status).toBe("waiting");
    expect(planGates(r)).toEqual([]);
  });

  it("allow1 AC-9: an entry added while the gate waits rebuilds the card; an a on the rebuilt card approves", async () => {
    const list = ["true", "test", ".claude/bin/verify", ".claude/bin/trace"];
    const r = repo({ run: { allowedCommands: list } });
    const tasks: PlanSubtask[] = [
      { id: "T1", ac: ["AC-1"], desc: "create the hello file", verify: "ls hello.txt" },
      { id: "T2", ac: ["AC-2"], desc: "create the bye file", verify: "test -f bye.txt" },
    ];
    await toPlanApprove(r, [plan({ tasks }), impl({ status: "BLOCKED", report: "stop here" })]);
    expect(factsOf(r).map((f) => f.trim())).toContain("refused: not on the list: ls hello.txt");
    r.out.length = 0;
    const p = prompter(["a", "a"], (i) => {
      if (i !== 0) return;
      patchGates(r.dir, { run: { allowedCommands: [...list, "ls"] } });
      commitAll(r, "chore: allow ls");
    });
    expect(await resumeRun({ ...r.opts(), prompter: p }), text(r)).toBe(3);
    const out = text(r);
    // The first a showed the rebuilt card, with no refusal, instead of the refusal message.
    expect(out).not.toContain(NO_APPROVE);
    expect(out.match(/━━ Plan B1: 2 task\(s\)/g)?.length).toBe(2);
    const rebuilt = out.slice(out.lastIndexOf("━━ Plan B1"));
    expect(rebuilt).not.toContain("refused:");
    expect(planGates(r)).toEqual(["approve"]);
    const run = r.run();
    expect(run.next).toBe("gate:limit");
    expect(run.limitReason).toBe("blocked");
  });

  it("allow1 AC-9: a reject records the refusals; the plan role's prompt holds the comment and the Refused line", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: ONE_REFUSED }), plan()]);
    expect(await resumeRun({ ...r.opts({ gate: ["r", "use the listed commands"] }) }), text(r)).toBe(3);
    const rec = r.run().gates.find((g) => g.gate === "gate:plan-approve");
    expect(rec).toMatchObject({ decision: "reject", comment: "use the listed commands", refused: ["T1: a refused command (npx): npx foo"] });
    const prompt = r.logged()[4]?.prompt ?? "";
    expect(prompt).toContain("use the listed commands");
    expect(prompt).toContain("Refused by the allow list: T1: a refused command (npx): npx foo");
    // The first plan call had no reject to answer.
    expect(r.logged()[3]?.prompt).not.toContain("Refused by the allow list:");
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("allow1 AC-9: a reject of a plan with no refused verify adds no refused key", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), plan()]);
    expect(await resumeRun({ ...r.opts({ gate: ["r", "smaller"] }) }), text(r)).toBe(3);
    const rec = r.run().gates.find((g) => g.gate === "gate:plan-approve");
    expect(rec?.decision).toBe("reject");
    expect(rec && "refused" in rec).toBe(false);
    expect(r.logged()[4]?.prompt).not.toContain("Refused by the allow list:");
  });
});

describe("allow1: the plan role's prompt", () => {
  it("allow1 AC-13: the plan prompt holds the effective list (the default) and the rule", async () => {
    const r = repo();
    await toPlanApprove(r, [plan()]);
    const prompt = r.logged()[3]?.prompt ?? "";
    expect(prompt).toContain(RULE);
    expect(prompt).toContain(".claude/bin/allowed --list");
    for (const e of DEFAULT_LIST) expect(prompt).toContain(`- ${e}\n`);
  });

  it("allow1 AC-13: the plan prompt holds the setting when gates.json has one", async () => {
    const list = ["true", "test", "pnpm vitest run", ".claude/bin/verify", ".claude/bin/trace"];
    const r = repo({ run: { allowedCommands: list } });
    await toPlanApprove(r, [plan()]);
    const prompt = r.logged()[3]?.prompt ?? "";
    expect(prompt).toContain(RULE);
    expect(prompt).toContain(list.map((e) => `- ${e}`).join("\n"));
    expect(prompt).not.toContain("- grep\n");
  });
});

describe("allow1: a broken allow list check at the plan step or card", () => {
  /** Start, merge, then the stub; the resume runs the plan step. */
  async function toPlanStep(r: Repo, body: string): Promise<void> {
    await toSpecMerge(r, [plan()]);
    mergeSpec(r);
    stub(r, body);
    r.out.length = 0;
  }

  it("allow1 AC-5: allowed --list exiting 2 at the plan step exits 1 with its line; next stays plan; no plan call", async () => {
    const r = repo();
    await toPlanStep(r, '[ "$1" = "--list" ] && { echo "allowed: jq not found" >&2; exit 2; }\nexit 0');
    expect(await resumeRun({ ...r.opts() })).toBe(1);
    expect(text(r)).toContain(failed(r, "allowed: jq not found"));
    expect(r.run().next).toBe("plan");
    expect(r.logged().length).toBe(3);
  });

  it("allow1 AC-5: allowed exiting with another code on a verify at the card exits 1; next stays gate:plan-approve", async () => {
    const r = repo();
    await toPlanStep(r, 'case "$1" in --list) echo true; exit 0;; "test -f hello.txt") exit 7;; esac\nexit 0');
    expect(await resumeRun({ ...r.opts() })).toBe(1);
    expect(text(r)).toContain(failed(r, ".claude/bin/allowed exited 7"));
    expect(r.run().next).toBe("gate:plan-approve");
    expect(r.logged().length).toBe(4);
  });

  it("allow1 AC-5: allowed that does not start at the card exits 1; next stays gate:plan-approve", async () => {
    const r = repo();
    // The plan step's --list call takes away the script's run permission, so the card's check does not start.
    await toPlanStep(r, '[ "$1" = "--list" ] && { chmod 644 "$0"; echo true; exit 0; }\nexit 0');
    expect(await resumeRun({ ...r.opts() })).toBe(1);
    expect(text(r)).toMatch(/The allow list check failed: \.claude\/bin\/allowed did not start \(.+\)\. Fix it, then agent-stack run --resume r-\S+\./);
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("allow1 AC-5: allowed exiting 2 on a verify at a resumed card exits 1 and records no approve", async () => {
    const r = repo();
    await toPlanApprove(r, [plan()]);
    stub(r, '[ "$1" = "test -f hello.txt" ] && { echo "allowed: entry 1 is bad" >&2; exit 2; }\nexit 0');
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) })).toBe(1);
    expect(text(r)).toContain(failed(r, "allowed: entry 1 is bad"));
    expect(r.run().next).toBe("gate:plan-approve");
    expect(planGates(r)).toEqual([]);
  });
});
