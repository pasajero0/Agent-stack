/**
 * Q1: the driver does not run unattended with cleanup off. At a start or a resume with a failing mark check, the run
 * stops at gate:cleanup-off before the first step; `g` goes on and is recorded in `run.gates`, `c` cancels.
 * The skill tells the operator to start the driver as the bare command.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resumeRun, startRun, statusRun } from "../../src/run/flows/runner/index.js";
import type { ProcessIo } from "../../src/run/adapters/process/leftovers.js";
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
    const code = await startRun({ ...r.opts(), processes: failingPs(), mode: "task", description: DESC });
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
    const code = await startRun({ ...r.opts({ gate: ["g", "a"] }), processes: failingPs(), mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(r.logged().length).toBeGreaterThan(0);
    const gates = runJson(r).gates.filter((g) => g.gate === "gate:cleanup-off");
    expect(gates).toHaveLength(1);
    expect(gates[0]?.decision).toBe("go-on");
    expect(runJson(r).card).toBeNull();
  });

  it("Q1 AC-3: the cancel answer cancels the run before any step", async () => {
    const r = fixed();
    const code = await startRun({ ...r.opts({ gate: ["c"] }), processes: failingPs(), mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(runJson(r).status).toBe("cancelled");
    expect(r.logged()).toHaveLength(0);
    expect(runJson(r).gates.map((g) => `${g.gate}:${g.decision}`)).toEqual(["gate:cleanup-off:cancel"]);
  });

  it("Q1 AC-4: an unknown answer asks again and nothing starts", async () => {
    const r = fixed();
    const code = await startRun({ ...r.opts({ gate: ["x", "c"] }), processes: failingPs(), mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(text(r)).toContain("Answer go-on (g) or cancel (c).");
    expect(r.logged()).toHaveLength(0);
  });

  it("Q1 AC-5: a resume with cleanup off stops at the gate too, and --answer g goes on", async () => {
    const r = fixed();
    const io = failingPs();
    expect(await startRun({ ...r.opts(), processes: io, mode: "task", description: DESC })).toBe(3);
    expect(await resumeRun({ ...r.opts(), processes: io })).toBe(3);
    expect(r.logged()).toHaveLength(0);
    const code = await resumeRun({ ...r.opts({ gate: ["g", "a"] }), processes: io });
    expect(code, text(r)).toBe(0);
    expect(runJson(r).gates.some((g) => g.gate === "gate:cleanup-off" && g.decision === "go-on")).toBe(true);
  });

  it("Q1 AC-5: under --answer the go-on answer is taken at the gate, and a later gate waits for the human", async () => {
    const r = fixed();
    const io = failingPs();
    expect(await startRun({ ...r.opts(), processes: io, mode: "task", description: DESC })).toBe(3);
    const code = await resumeRun({ ...r.opts(), processes: io, answers: ["g"] });
    expect(code, text(r)).toBe(3);
    expect(runJson(r).gates.map((g) => g.gate)).toEqual(["gate:cleanup-off"]);
    expect(runJson(r).card?.gate).toBe("accept");
  });

  it("F1 AC-2: --answer at another gate with cleanup off is refused, names gate:cleanup-off and keeps that gate's card", async () => {
    const r = fixed();
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    expect(runJson(r).card?.gate).toBe("accept");
    r.out.length = 0;
    const code = await resumeRun({ ...r.opts(), processes: failingPs(), answers: ["a"] });
    expect(code, text(r)).toBe(1);
    expect(text(r)).toContain("gate:cleanup-off");
    expect(text(r)).toContain("--answer g --answer <answer>");
    expect(text(r)).toContain(REASON);
    expect(text(r)).not.toContain("The gate changed");
    expect(runJson(r).card?.gate).toBe("accept");
    expect(runJson(r).status).toBe("waiting");
    expect(runJson(r).gates).toHaveLength(0);
  });

  it("F1 AC-2: --answer g first, then the waiting gate's answer, goes on at gate:cleanup-off and answers that gate", async () => {
    const r = fixed();
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
    const code = await resumeRun({ ...r.opts(), processes: failingPs(), answers: ["g", "a"] });
    expect(code, text(r)).toBe(0);
    expect(runJson(r).gates.map((g) => `${g.gate}:${g.decision}`)).toEqual(["gate:cleanup-off:go-on", "gate:accept:accept"]);
    expect(runJson(r).status).toBe("finished");
  });

  it("F1 AC-3: a resume with a passing mark check clears the stale cleanup-off card before the loop", async () => {
    const r = fixed();
    expect(await startRun({ ...r.opts(), processes: failingPs(), mode: "task", description: DESC })).toBe(3);
    expect(runJson(r).card?.gate).toBe("cleanup-off");
    const stop = new AbortController();
    stop.abort();
    expect(await resumeRun({ ...r.opts({ signal: stop.signal }), processes: failingPs(null) })).toBe(1);
    expect(runJson(r).card).toBeNull();
    expect(runJson(r).gates).toHaveLength(0);
    expect(r.logged()).toHaveLength(0);
  });

  it("F1 AC-3: --answer at a stale cleanup-off card is not used once cleanup works, and the run goes on", async () => {
    const r = fixed();
    expect(await startRun({ ...r.opts(), processes: failingPs(), mode: "task", description: DESC })).toBe(3);
    const code = await resumeRun({ ...r.opts(), processes: failingPs(null), answers: ["g"] });
    expect(code, text(r)).toBe(3);
    expect(text(r)).toContain("not used");
    expect(runJson(r).card?.gate).toBe("accept");
    expect(runJson(r).gates).toHaveLength(0);
  });

  it("Q1 AC-1: --answer c at a stale cleanup-off card still cancels the run", async () => {
    const r = fixed();
    expect(await startRun({ ...r.opts(), processes: failingPs(), mode: "task", description: DESC })).toBe(3);
    const code = await resumeRun({ ...r.opts(), processes: failingPs(null), answers: ["c"] });
    expect(code, text(r)).toBe(0);
    expect(runJson(r).status).toBe("cancelled");
    expect(runJson(r).gates.map((g) => `${g.gate}:${g.decision}`)).toEqual(["gate:cleanup-off:cancel"]);
    expect(r.logged()).toHaveLength(0);
  });

  it("Q1 AC-1: a different --answer at a stale cleanup-off card is refused once cleanup works, names the gate the run is at, applies nothing", async () => {
    const r = fixed();
    expect(await startRun({ ...r.opts(), processes: failingPs(), mode: "task", description: DESC })).toBe(3);
    const next = r.run().next;
    r.out.length = 0;
    const code = await resumeRun({ ...r.opts(), processes: failingPs(null), answers: ["a"] });
    expect(code, text(r)).toBe(1);
    expect(text(r)).toContain("gate:cleanup-off is gone");
    expect(text(r)).toContain(`is at ${next}`);
    expect(text(r)).toContain("Nothing was applied");
    expect(runJson(r).status).toBe("waiting");
    expect(runJson(r).gates).toHaveLength(0);
    expect(r.logged()).toHaveLength(0);
  });

  it("F1 AC-4: run --status names gate:cleanup-off when the run waits there", async () => {
    const r = fixed();
    expect(await startRun({ ...r.opts(), processes: failingPs(), mode: "task", description: DESC })).toBe(3);
    const lines: string[] = [];
    expect(await statusRun({ ...r.opts(), out: (l) => lines.push(l) })).toBe(0);
    expect(lines[0]).toContain("waiting at gate:cleanup-off");
    expect(lines.join("\n")).toContain(REASON);
  });

  it("Q1 AC-6: with a working ps there is no gate and nothing changes", async () => {
    const r = fixed();
    const code = await startRun({ ...r.opts({ gate: ["a"] }), processes: failingPs(null), mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    expect(text(r)).not.toContain("cleanup-off");
    expect(runJson(r).gates.map((g) => g.gate)).toEqual(["gate:accept"]);
  });
});

describe("F1: the glossary", () => {
  it("F1 AC-1: the Cleanup entry says the driver stops at gate:cleanup-off, g goes on, c cancels", () => {
    const glossary = readFileSync(join(__dirname, "../../docs/GLOSSARY.md"), "utf8");
    const entry = glossary.split("\n- **Cleanup**")[1]?.split("\n- **")[0] ?? "";
    expect(entry).toContain("gate:cleanup-off");
    expect(entry).toMatch(/`g` goes on/);
    expect(entry).toMatch(/`c` cancels/);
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
