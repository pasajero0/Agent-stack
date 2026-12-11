/**
 * The gate:plan-approve card line and its source. Spec: docs/specs/effort1/SPEC.md (Contract "The plan-approve
 * card line"; AC-8, AC-21).
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, patchGates } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { sha256 } from "../../src/run/blocks/gate/card.js";
import { makeFakeExecutable, repo, text, type Json, type Repo } from "./engine-fixture.js";
import { clarify, mergeSpec, plan, scout, spec, TASK_DESC, TASKS_PATH, type PlanSubtask } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const SIX_AC = [
  "---",
  "stage: B1",
  "---",
  "",
  "# Greeting",
  "",
  "## Acceptance criteria",
  "",
  ...[1, 2, 3, 4, 5, 6].map((n) => `- **AC-${n}:** WHEN a thing happens, THE SYSTEM SHALL do thing ${n}.`),
  "",
].join("\n");

const TASKS: PlanSubtask[] = [
  { id: "T1", ac: ["AC-1", "AC-2", "AC-3"], tier: "M", complexity: "high", desc: "add the cache", verify: "test -f a.txt" },
  { id: "T2", ac: ["AC-4"], tier: "S", complexity: "low", desc: "check the token expiry", verify: "test -f b.txt" },
  { id: "T3", ac: ["AC-5", "AC-6"], tier: "L", complexity: "low", splitReason: "rename used\nby all\t modules\u0001x", desc: "rename getTotal", verify: "test -f c.txt" },
];

/** Start to gate:plan-approve (exit 3) with a six-criteria spec; `after` are the role calls after the spec. */
async function toGate(r: Repo, after: Json[]): Promise<void> {
  r.script([scout(), clarify(), spec({ writes: { "docs/specs/B1/SPEC.md": SIX_AC } }), ...after]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  mergeSpec(r);
  expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
}

describe("plan-approve card line", () => {
  it("effort1 AC-8: the card line shows tier, complexity, route, risky and not split, as the Contract's examples", async () => {
    const r = repo();
    await toGate(r, [plan({ tasks: TASKS })]);
    const facts = r.run().card?.facts ?? [];
    expect(facts).toContain("T1  M · high -> opus · high · AC-1,2,3   add the cache");
    expect(facts).toContain("T2  S · low -> opus · high · risky · AC-4   check the token expiry");
    expect(facts).toContain("T3  L · low -> sonnet · medium · not split: rename used by all modules?x · AC-5,6   rename getTotal");
  });
});

describe("plan-approve base check", () => {
  it("Q1 AC-1: a verify that is green on the base tree is marked on the card; a red one is not", async () => {
    const r = repo();
    const tasks = TASKS.map((t) => (t.id === "T2" ? { ...t, verify: "true" } : t));
    await toGate(r, [plan({ tasks })]);
    const facts = r.run().card?.facts ?? [];
    const at = (id: string): string => facts.slice(facts.findIndex((f) => f.startsWith(`${id}  `))).slice(0, 3).join("\n");
    expect(at("T2")).toContain("plan defect: this verify is already green on the base tree");
    expect(at("T1").split("\n").slice(0, 2).join("\n")).not.toContain("plan defect");
    expect(facts.filter((f) => f.includes("plan defect"))).toHaveLength(1);
  });

  it("Q1 AC-1: a refused verify is not run for the base check", async () => {
    const r = repo();
    const tasks = TASKS.map((t) => (t.id === "T1" ? { ...t, verify: "touch ran.txt" } : t));
    await toGate(r, [plan({ tasks })]);
    expect(existsSync(join(r.dir, "ran.txt"))).toBe(false);
    expect((r.run().card?.facts ?? []).join("\n")).not.toContain("plan defect");
  });
});

describe("plan-approve card source", () => {
  it("effort1 AC-21: a routing edit while the gate waits refuses --answer a and shows the new routes; a reject keeps the subtasks.json planSha256", async () => {
    const r = repo();
    await toGate(r, [plan({ tasks: TASKS }), plan({ tasks: TASKS })]);
    const old = r.run().card?.source;
    const tasksText = readFileSync(join(r.dir, TASKS_PATH), "utf8");
    const routes = ["sonnet·low", "sonnet·medium", "opus·high", "sonnet·low", "sonnet·medium", "opus·high", "sonnet·medium", "opus·medium", "opus·high", "opus·high", "opus·high"];
    expect(old).toBe(sha256(`${tasksText}\n${routes.join("\n")}`));

    const gates = JSON.parse(readFileSync(join(r.dir, ".claude/gates.json"), "utf8")) as { routing: Record<string, Record<string, string>> };
    patchGates(r.dir, { routing: { ...gates.routing, M: { ...gates.routing["M"], high: "haiku·low" } } });
    // The resume wants a clean tree.
    git(r.dir, "commit", "-qam", "edit routing");
    expect(await resumeRun({ ...r.opts(), answers: ["a"] })).toBe(1);
    expect(text(r)).toContain("The gate changed since its card was shown");
    const run = r.run();
    expect(run.next).toBe("gate:plan-approve");
    expect(run.card?.source).not.toBe(old);
    expect(run.card?.facts).toContain("T1  M · high -> haiku · low · AC-1,2,3   add the cache");
    expect(run.gates.at(-1)?.decision).not.toBe("approve");

    expect(await resumeRun({ ...r.opts({ gate: ["r", "redo", "c"] }) }), text(r)).toBe(0);
    const reject = r.run().gates.find((g) => g.decision === "reject");
    expect(reject?.planSha256).toBe(sha256(tasksText));
  });
});
