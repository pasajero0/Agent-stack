/**
 * defer1: a spec changed after its approval, in spec flow `branch`. gate:spec-approve shows the diff; `a <reason>`
 * writes the `## Changes` entry and commits only the spec file. Spec: docs/specs/defer1/SPEC.md, Contract "Spec
 * change", AC-4, AC-7, AC-11.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { makeFakeExecutable, repo, sh, text, type Repo } from "./engine-fixture.js";
import { clarify, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, TASKS_PATH, twoTasksDone } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const WORK = "release/1.0";
const REASON = "bye in one line, as the human asked";
const UNCOVERED = "The changed spec cannot be approved with this plan: no task covers AC-3 of the spec. Remove the criterion, answer p <reason> to rebuild the sub-tasks not done, or cancel.";
const PLAIN_A = "Answer a and one line on why the spec changed; the driver writes the ## Changes entry and commits the spec.";

/** Today as YYYY-MM-DD, local time, as the driver writes it into the entry. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A run in spec flow branch, with the spec approved, waiting at gate:plan-approve (exit 3). */
async function toPlanWaiting(): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  r.script([scout(), clarify(), spec(), plan()]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:plan-approve");
  return r;
}

/** The spec with AC-2 reworded, plus `extra` at the end; not committed. */
const changedSpec = (extra = ""): string => specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line.") + extra;

/** Edits the spec in the working tree, then resumes to gate:spec-approve (exit 3). */
async function editAndShow(r: Repo, body: string): Promise<void> {
  write(r.dir, SPEC_PATH, body);
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:spec-approve");
  expect(r.run().returnTo).toBe("gate:plan-approve");
}

const read = (r: Repo, path: string): string => readFileSync(join(r.dir, path), "utf8");
const facts = (r: Repo): string => r.run().card?.facts.join("\n") ?? "";

describe("defer1: approve a changed spec with a <reason> (AC-4)", () => {
  it("defer1 AC-4: the card shows the change, the diff and the answers a <reason>, r and c; its source is the working-tree blob", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    const card = r.run().card;
    expect(card?.gate).toBe("spec-approve");
    expect(facts(r)).toContain("changed since the approval: +1 −1 lines; uncommitted: yes");
    expect(facts(r)).toContain("+- **AC-2:** WHEN the greeting is read, THE SYSTEM SHALL say bye too, in one line.");
    expect(facts(r)).toContain("-- **AC-2:** WHEN the greeting is read, THE SYSTEM SHALL say bye too.");
    expect(card?.prompts[0]?.answers).toEqual([
      { key: "a", word: "approve", follows: "text", label: "approve; the driver writes the ## Changes entry and commits the spec" },
      { key: "p", word: "replan", follows: "text", label: "approve, then rebuild the sub-tasks not done against the new spec" },
      { key: "r", word: "restore", follows: null, label: "restore the approved spec" },
      { key: "c", word: "cancel", follows: null, label: "cancel" },
    ]);
    expect(card?.source).toBe(sh(r.dir, "hash-object", SPEC_PATH));
    expect(card?.source).not.toBe(sh(r.dir, "rev-parse", `HEAD:${SPEC_PATH}`));
  });

  it("defer1 AC-4: a <reason> with an uncommitted change and another dirty file commits only the spec and returns to gate:accept", async () => {
    const r = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", WORK);
    r.script([scout(), clarify(), spec(), plan(), ...twoTasksDone()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    // A live driver (this process): verify finds the stage through the run (v04 AC-89).
    expect(await resumeRun({ ...r.opts({ gate: ["a", "a"], pid: process.pid }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    const approved = r.run().specApproved;
    const tasks = read(r, TASKS_PATH);
    write(r.dir, "other.txt", "not the spec\n");
    write(r.dir, SPEC_PATH, changedSpec());
    expect(await resumeRun({ ...r.opts({ pid: process.pid }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    expect(r.run().returnTo).toBe("gate:accept");
    expect(await resumeRun({ ...r.opts({ gate: [`a ${REASON}`], pid: process.pid }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:accept");
    expect(run.returnTo).toBeNull();
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(`docs(b1): spec — ${REASON}`);
    expect(sh(r.dir, "show", "--name-only", "--format=", "HEAD")).toBe(SPEC_PATH);
    expect(sh(r.dir, "status", "--porcelain", "--", "other.txt")).toBe("?? other.txt");
    expect(sh(r.dir, "status", "--porcelain", "--", SPEC_PATH)).toBe("");
    expect(run.specApproved).toBe(sh(r.dir, "rev-parse", `HEAD:${SPEC_PATH}`));
    expect(run.specApproved).not.toBe(approved);
    expect(read(r, SPEC_PATH)).toBe(`${changedSpec()}\n## Changes\n\n- ${today()} — ${REASON} (approved at gate:spec-approve, run ${run.id})\n`);
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:spec-approve", decision: "approve", comment: REASON });
    expect(read(r, TASKS_PATH)).toBe(tasks);
  });

  it("defer1 AC-4: the entry goes right after an existing ## Changes heading and one blank line; older entries stay below", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec("\n## Changes\n\n- 2026-11-20 — an older entry.\n"));
    expect(await resumeRun({ ...r.opts({ gate: [`a ${REASON}`] }) }), text(r)).toBe(3);
    const id = r.run().id;
    expect(read(r, SPEC_PATH)).toBe(
      changedSpec(`\n## Changes\n\n- ${today()} — ${REASON} (approved at gate:spec-approve, run ${id})\n- 2026-11-20 — an older entry.\n`)
    );
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("defer1 AC-4: a diff over 200 lines shows 200 lines, then … <m> more lines", async () => {
    const r = await toPlanWaiting();
    const extra = Array.from({ length: 250 }, (_, i) => `extra line ${i}`).join("\n") + "\n";
    await editAndShow(r, specMd() + extra);
    const card = r.run().card;
    const diff = card?.facts.find((f) => f.includes("@@")) ?? "";
    const lines = diff.split("\n");
    const more = lines.findIndex((l) => /^… \d+ more lines$/.test(l));
    // The hunk: one @@ line, 3 context lines and 250 added lines = 254; 200 are shown.
    expect(lines[more]).toBe("… 54 more lines");
    expect(lines.slice(0, more).filter((l) => /^[@ +-]/.test(l)).length).toBe(200);
    expect(facts(r)).toContain("changed since the approval: +250 −0 lines; uncommitted: yes");
  });

  it("defer1 AC-11: a reason with $(touch x) reaches git as argv: the subject holds it and no file x appears", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    const reason = "bye $(touch x) `touch y` in one line";
    expect(await resumeRun({ ...r.opts({ gate: [`a ${reason}`] }) }), text(r)).toBe(3);
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(`docs(b1): spec — ${reason}`);
    expect(existsSync(join(r.dir, "x"))).toBe(false);
    expect(existsSync(join(r.dir, "y"))).toBe(false);
    expect(r.run().gates.at(-1)?.comment).toBe(reason);
  });

  it("defer1 AC-4: a plain a works after a human commit with a new ## Changes entry; the driver commits nothing", async () => {
    const r = await toPlanWaiting();
    write(r.dir, SPEC_PATH, changedSpec("\n## Changes\n\n- 2026-11-23 — AC-2: bye in one line.\n"));
    git(r.dir, "add", SPEC_PATH);
    git(r.dir, "commit", "-q", "-m", "docs(b1): spec — read twice");
    const head = sh(r.dir, "rev-parse", "HEAD");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(facts(r)).toContain("uncommitted: no");
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    expect(r.run().next).toBe("gate:plan-approve");
    expect(r.run().specApproved).toBe(sh(r.dir, "rev-parse", `HEAD:${SPEC_PATH}`));
  });
});

describe("defer1: a that cannot be taken (AC-11)", () => {
  it("defer1 AC-11: an uncovered criterion refuses a <reason> with the Contract text; the plan, the spec and HEAD stay", async () => {
    const r = await toPlanWaiting();
    const body = changedSpec("- **AC-3:** WHEN the greeting ends, THE SYSTEM SHALL wave.\n");
    const tasks = read(r, TASKS_PATH);
    const head = sh(r.dir, "rev-parse", "HEAD");
    await editAndShow(r, changedSpec());
    // AC-3 comes while gate:spec-approve waits; the new card is shown first.
    write(r.dir, SPEC_PATH, body);
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(facts(r)).toContain("+- **AC-3:**");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: [`a ${REASON}`] })).toBe(1);
    expect(text(r)).toContain(UNCOVERED);
    expect(read(r, SPEC_PATH)).toBe(body);
    expect(read(r, TASKS_PATH)).toBe(tasks);
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    const run = r.run();
    expect(run.next).toBe("gate:spec-approve");
    expect(run.status).toBe("waiting");
    expect(run.gates.filter((g) => g.gate === "gate:spec-approve").map((g) => g.decision)).toEqual(["approve"]);
  });

  it("defer1 AC-11: a plain a with an uncommitted change is refused with the Contract text", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["a"] })).toBe(1);
    expect(text(r)).toContain(PLAIN_A);
    expect(read(r, SPEC_PATH)).toBe(changedSpec());
    expect(r.run().next).toBe("gate:spec-approve");
  });

  it("defer1 AC-11: a plain a after a commit with no new ## Changes entry is refused with the Contract text", async () => {
    const r = await toPlanWaiting();
    write(r.dir, SPEC_PATH, changedSpec());
    git(r.dir, "add", SPEC_PATH);
    git(r.dir, "commit", "-q", "-m", "docs(b1): spec — read twice");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["a"] })).toBe(1);
    expect(text(r)).toContain(PLAIN_A);
    expect(r.run().next).toBe("gate:spec-approve");
  });

  it("defer1 AC-11: a reason over 120 characters or with a control character is refused and changes no file", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    const head = sh(r.dir, "rev-parse", "HEAD");
    for (const answer of [`a ${"x".repeat(121)}`, "a bye\u0007 in one line"]) {
      r.out.length = 0;
      expect(await resumeRun({ ...r.opts(), answers: [answer] })).toBe(1);
      expect(text(r)).toContain("The reason must be one line of at most 120 characters.");
      expect(read(r, SPEC_PATH)).toBe(changedSpec());
      expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
      expect(r.run().next).toBe("gate:spec-approve");
    }
    // 120 characters is still one valid reason.
    expect(await resumeRun({ ...r.opts(), answers: [`a ${"y".repeat(120)}`] }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("defer1 AC-11: a refused spec commit removes the record, puts the spec back as before, keeps waiting and exits 1", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    const approved = r.run().specApproved;
    const head = sh(r.dir, "rev-parse", "HEAD");
    const hook = join(r.dir, ".git/hooks/pre-commit");
    write(r.dir, ".git/hooks/pre-commit", "#!/bin/sh\necho 'the hook says no'\nexit 1\n");
    chmodSync(hook, 0o755);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: [`a ${REASON}`] }) })).toBe(1);
    const t = text(r);
    expect(t).toContain("The spec commit was refused:\n");
    expect(t).toContain("the hook says no");
    expect(t).toContain(`Fix the cause, then agent-stack run --resume ${r.run().id}.`);
    expect(read(r, SPEC_PATH)).toBe(changedSpec());
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    expect(sh(r.dir, "diff", "--cached", "--name-only")).toBe("");
    const run = r.run();
    expect(run.next).toBe("gate:spec-approve");
    expect(run.status).toBe("waiting");
    expect(run.specApproved).toBe(approved);
    expect(run.gates.filter((g) => g.gate === "gate:spec-approve").map((g) => g.decision)).toEqual(["approve"]);
    // The cause fixed, the same answer goes through.
    rmSync(hook);
    expect(await resumeRun({ ...r.opts({ gate: [`a ${REASON}`] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("defer1 AC-11: a missing spec file at gate:spec-approve exits 1 with the Contract text", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    rmSync(join(r.dir, SPEC_PATH));
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() })).toBe(1);
    expect(text(r)).toContain(`${SPEC_PATH} is missing. Restore it, then agent-stack run --resume ${r.run().id}.`);
    expect(r.run().next).toBe("gate:spec-approve");
  });

  it("defer1 AC-11: text after a at the first approval stays invalid", async () => {
    const r = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", WORK);
    r.script([scout(), clarify(), spec()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    const head = sh(r.dir, "rev-parse", "HEAD");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["a looks good"] })).toBe(1);
    expect(text(r)).toContain("Answer approve (a), reject (r) <comment> or cancel (c).");
    expect(r.run().next).toBe("gate:spec-approve");
    expect(r.run().specApproved).toBeNull();
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
  });
});

describe("defer1: a <reason> under --resume --answer (AC-7)", () => {
  it("defer1 AC-7: --resume --answer 'a <reason>' approves the changed spec and is recorded in run.gates with its text", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    expect(await resumeRun({ ...r.opts(), answers: [`a ${REASON}`] }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:plan-approve");
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:spec-approve", decision: "approve", comment: REASON });
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(`docs(b1): spec — ${REASON}`);
  });
});
