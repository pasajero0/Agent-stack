/**
 * Q1: the driver does not run unattended with cleanup off. At a start or a resume with a failing mark check, the run
 * stops at gate:cleanup-off before the first step; `g` goes on and is recorded in `run.gates`, `c` cancels.
 * The skill tells the operator to start the driver as the bare command.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import type { ProcessIo } from "../../src/run/leftovers.js";
import { cleanupProjects } from "../hooks/fixture.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(cleanupProjects);

const REASON = "ps failed: sysmon request failed with error: sysmond service not found";

/** A fake ps that fails: the mark check gives `reason`, and nothing else is ever read. */
function failingPs(reason: string | null = REASON): ProcessIo {
  return { read: () => [], readAsync: async () => [], kill: vi.fn(), markCheck: () => reason };
}

const fixed = (): Repo => {
  const r = repo();
  r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
  return r;
};

const runJson = (r: Repo): { gates: { gate: string; decision: string }[]; status: string; card: { gate: string } | null } =>
  JSON.parse(readFileSync(join(r.dir, ".claude/tmp/runs", r.run().id, "run.json"), "utf8"));

describe("Q1: gate:cleanup-off", () => {
  it("Q1 AC-1: with cleanup off and no answer the run stops at the gate with the reason, before the first step", async () => {
    const r = fixed();
    const code = await startRun({ ...r.opts(), processes: failingPs(), mode: "quick", description: DESC });
    expect(code, text(r)).toBe(3);
    expect(text(r)).toContain(REASON);
    expect(text(r)).toContain("gate:cleanup-off");
    expect(text(r)).toContain("bare command");
    expect(text(r)).not.toContain("->");
    expect(r.logged()).toHaveLength(0);
    expect(runJson(r).status).toBe("waiting");
    expect(runJson(r).card?.gate).toBe("cleanup-off");
  });

  it("Q1 AC-2: the go-on answer starts the first step and is recorded in the run file", async () => {
    const r = fixed();
    const code = await startRun({ ...r.opts({ gate: ["g", "a"] }), processes: failingPs(), mode: "quick", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(r.logged().length).toBeGreaterThan(0);
    const gates = runJson(r).gates.filter((g) => g.gate === "gate:cleanup-off");
    expect(gates).toHaveLength(1);
    expect(gates[0]?.decision).toBe("go-on");
    expect(runJson(r).card).toBeNull();
  });

  it("Q1 AC-3: the cancel answer cancels the run before any step", async () => {
    const r = fixed();
    const code = await startRun({ ...r.opts({ gate: ["c"] }), processes: failingPs(), mode: "quick", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(runJson(r).status).toBe("cancelled");
    expect(r.logged()).toHaveLength(0);
    expect(runJson(r).gates.map((g) => `${g.gate}:${g.decision}`)).toEqual(["gate:cleanup-off:cancel"]);
  });

  it("Q1 AC-4: an unknown answer asks again and nothing starts", async () => {
    const r = fixed();
    const code = await startRun({ ...r.opts({ gate: ["x", "c"] }), processes: failingPs(), mode: "quick", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(text(r)).toContain("Answer g");
    expect(r.logged()).toHaveLength(0);
  });

  it("Q1 AC-5: a resume with cleanup off stops at the gate too, and --answer g goes on", async () => {
    const r = fixed();
    const io = failingPs();
    expect(await startRun({ ...r.opts(), processes: io, mode: "quick", description: DESC })).toBe(3);
    expect(await resumeRun({ ...r.opts(), processes: io })).toBe(3);
    expect(r.logged()).toHaveLength(0);
    const code = await resumeRun({ ...r.opts({ gate: ["g", "a"] }), processes: io });
    expect(code, text(r)).toBe(0);
    expect(runJson(r).gates.some((g) => g.gate === "gate:cleanup-off" && g.decision === "go-on")).toBe(true);
  });

  it("Q1 AC-5: under --answer the go-on answer is taken at the gate, and a later gate waits for the human", async () => {
    const r = fixed();
    const io = failingPs();
    expect(await startRun({ ...r.opts(), processes: io, mode: "quick", description: DESC })).toBe(3);
    const code = await resumeRun({ ...r.opts(), processes: io, answers: ["g"] });
    expect(code, text(r)).toBe(3);
    expect(runJson(r).gates.map((g) => g.gate)).toEqual(["gate:cleanup-off"]);
    expect(runJson(r).card?.gate).toBe("accept");
  });

  it("Q1 AC-6: with a working ps there is no gate and nothing changes", async () => {
    const r = fixed();
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: failingPs(null), mode: "quick", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(text(r)).not.toContain("cleanup-off");
    expect(runJson(r).gates.map((g) => g.gate)).toEqual(["gate:accept"]);
  });
});

describe("Q1: the drive skill", () => {
  it("Q1 AC-7: the skill tells the operator to start the driver only as the bare command", () => {
    const skill = readFileSync(join(__dirname, "../../templates/claude/skills/drive/SKILL.md"), "utf8");
    expect(skill).toMatch(/only as the bare command/);
    expect(skill).toMatch(/node bin\/cli\.mjs run/);
    expect(skill).toMatch(/Never join it with other\s+commands by `&&`, `;` or a pipe/);
    expect(skill).toMatch(/sandbox/);
  });
});
