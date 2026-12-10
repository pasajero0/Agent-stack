/**
 * metrics2 D1, D8: the answer source of a gate record. `run --resume --answer` with `--by` and `--ground` writes
 * them into every gate record its answers make, gate:cleanup-off included; a terminal answer is human/human; an
 * `--answer` without the flags and AGENT_STACK_GATE_INPUT record neither. Bad flags are refused before any action.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runCommand } from "../../src/commands/run.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import type { Prompter } from "../../src/run/adapters/run/gate.js";
import type { ProcessIo } from "../../src/run/adapters/process/leftovers.js";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { readRunStrict } from "../../src/run/core/run-file/store.js";
import type { RunFile } from "../../src/run/core/types/types.js";
import { cleanupProjects } from "../hooks/fixture.js";
import { DESC, impl, makeFakeExecutable, quietProcesses, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(cleanupProjects);

const REASON = "ps failed: sysmon request failed with error: sysmond service not found";

function failingPs(): ProcessIo {
  return { read: () => [], readAsync: async () => [], kill: vi.fn(), markCheck: () => REASON };
}

type RawGate = Record<string, unknown>;

const runPath = (r: Repo): string => join(r.dir, ".claude/tmp/runs", r.run().id, "run.json");
const rawGates = (r: Repo): RawGate[] => (JSON.parse(readFileSync(runPath(r), "utf8")) as { gates: RawGate[] }).gates;
const source = (g: RawGate | undefined): { by: unknown; ground: unknown; hasBy: boolean; hasGround: boolean } => ({
  by: g?.by,
  ground: g?.ground,
  hasBy: g !== undefined && "by" in g,
  hasGround: g !== undefined && "ground" in g,
});

/** A task run that waits at gate:accept: the fixture of the --answer tests. */
async function waitingAtAccept(): Promise<Repo> {
  const r = repo();
  r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
  expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(3);
  expect(r.run().card?.gate).toBe("accept");
  return r;
}

/** An injected prompter that answers like a person at a terminal. */
const terminalAnswers = (answers: string[]): Prompter => {
  let i = 0;
  return {
    terminal: true,
    async ask() {
      return i < answers.length ? (answers[i++] ?? null) : null;
    },
    close() {},
  };
};

describe("metrics2: answer source of a gate record", () => {
  it("metrics2 AC-2: --answer with --by and --ground writes both into the gate record", async () => {
    const r = await waitingAtAccept();
    const code = await resumeRun({ ...r.opts(), answers: ["a"], answerSource: { by: "chat", ground: "policy" } });
    expect(code, text(r)).toBe(0);
    const gates = rawGates(r);
    expect(gates.map((g) => g.gate)).toEqual(["gate:accept"]);
    expect(source(gates[0])).toMatchObject({ by: "chat", ground: "policy" });
  });

  it("metrics2 AC-2: the flags pass from the command line to the gate record", async () => {
    const r = await waitingAtAccept();
    const out: string[] = [];
    const code = await runCommand(undefined, undefined, { resume: true, answer: ["a"], by: "human", ground: "policy" }, { projectDir: r.dir, out: (l) => out.push(l), processes: quietProcesses() });
    expect(code, out.join("\n")).toBe(0);
    expect(source(rawGates(r)[0])).toMatchObject({ by: "human", ground: "policy" });
  });

  it("metrics2 AC-2: --by chat alone records by and no ground", async () => {
    const r = await waitingAtAccept();
    expect(await resumeRun({ ...r.opts(), answers: ["a"], answerSource: { by: "chat" } }), text(r)).toBe(0);
    expect(source(rawGates(r)[0])).toEqual({ by: "chat", ground: undefined, hasBy: true, hasGround: false });
  });

  it("metrics2 AC-2: --answer without the flags records neither", async () => {
    const r = await waitingAtAccept();
    expect(await resumeRun({ ...r.opts(), answers: ["a"] }), text(r)).toBe(0);
    expect(source(rawGates(r)[0])).toMatchObject({ hasBy: false, hasGround: false });
  });

  it("metrics2 AC-2: an answer from AGENT_STACK_GATE_INPUT records neither", async () => {
    const r = await waitingAtAccept();
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    const gates = rawGates(r);
    expect(gates.map((g) => g.gate)).toEqual(["gate:accept"]);
    expect(source(gates[0])).toMatchObject({ hasBy: false, hasGround: false });
  });

  it("metrics2 AC-2: an answer typed at a terminal records by human and ground human", async () => {
    const r = await waitingAtAccept();
    expect(await resumeRun({ ...r.opts(), prompter: terminalAnswers(["a"]) }), text(r)).toBe(0);
    const gates = rawGates(r);
    expect(gates.map((g) => g.gate)).toEqual(["gate:accept"]);
    expect(source(gates[0])).toMatchObject({ by: "human", ground: "human" });
  });

  it("metrics2 AC-2: gate:cleanup-off and the waiting gate answered in one resume both get the source", async () => {
    const r = await waitingAtAccept();
    const code = await resumeRun({ ...r.opts(), processes: failingPs(), answers: ["g", "a"], answerSource: { by: "chat", ground: "policy" } });
    expect(code, text(r)).toBe(0);
    const gates = rawGates(r);
    expect(gates.map((g) => `${String(g.gate)}:${String(g.decision)}`)).toEqual(["gate:cleanup-off:go-on", "gate:accept:accept"]);
    for (const g of gates) expect(source(g)).toMatchObject({ by: "chat", ground: "policy" });
  });

  it("metrics2 AC-2: gate:cleanup-off answered at the cleanup-off card under --answer gets the source", async () => {
    const r = repo();
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    const io = failingPs();
    expect(await startRun({ ...r.opts(), processes: io, mode: "task", description: DESC })).toBe(3);
    expect(r.run().card?.gate).toBe("cleanup-off");
    expect(await resumeRun({ ...r.opts(), processes: io, answers: ["g"], answerSource: { ground: "human" } }), text(r)).toBe(3);
    const gates = rawGates(r);
    expect(gates.map((g) => g.gate)).toEqual(["gate:cleanup-off"]);
    expect(source(gates[0])).toEqual({ by: undefined, ground: "human", hasBy: false, hasGround: true });
  });
});

describe("metrics2: bad --by and --ground", () => {
  const cases: { name: string; options: Parameters<typeof runCommand>[2]; message: string }[] = [
    { name: "a --by value other than chat or human", options: { resume: true, answer: ["a"], by: "bot" }, message: "--by takes chat or human" },
    { name: "a --ground value other than policy or human", options: { resume: true, answer: ["a"], ground: "chat" }, message: "--ground takes policy or human" },
    { name: "--by without --resume", options: { answer: ["a"], by: "chat" }, message: "--by and --ground need --resume with --answer" },
    { name: "--ground with --resume and no --answer", options: { resume: true, ground: "policy" }, message: "--by and --ground need --resume with --answer" },
    { name: "--by with --resume and an empty --answer list", options: { resume: true, answer: [], by: "human" }, message: "--by and --ground need --resume with --answer" },
  ];
  for (const c of cases) {
    it(`metrics2 AC-11: ${c.name} prints its message, exits 1 and changes no file`, async () => {
      const r = await waitingAtAccept();
      const path = runPath(r);
      const before = readFileSync(path);
      const out: string[] = [];
      const code = await runCommand(undefined, undefined, c.options, { projectDir: r.dir, out: (l) => out.push(l), processes: quietProcesses() });
      expect(code).toBe(1);
      expect(out).toEqual([c.message]);
      expect(readFileSync(path).equals(before)).toBe(true);
      expect(r.run().status).toBe("waiting");
    });
  }
});

describe("metrics2: old and bad run files", () => {
  const A = "r-20260101-000000";
  const B = "r-20260102-000000";
  let dir = "";
  afterEach(() => {
    if (dir !== "") rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  function putRun(id: string, gates: RawGate[]): void {
    const body: RunFile = {
      id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
      next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
      size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
      humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
      estimateSec: null,
    };
    const d = join(dir, ".claude", "tmp", "runs", id);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "run.json"), JSON.stringify({ ...body, gates, names: "jira" }));
  }

  const record = (over: RawGate = {}): RawGate => ({ gate: "gate:accept", at: "2026-01-01T00:00:00.000Z", decision: "accept", comment: null, ...over });

  it("metrics2 AC-12: a run file whose gate records have no by or ground loads as before", () => {
    dir = mkdtempSync(join(tmpdir(), "metrics2-source-"));
    putRun(A, [record()]);
    const run = readRunStrict(dir, A);
    expect(run.gates).toHaveLength(1);
    expect("by" in (run.gates[0] ?? {})).toBe(false);
    expect("ground" in (run.gates[0] ?? {})).toBe(false);
    const s = collectStats(dir, new Date("2026-01-02T00:00:00Z"));
    expect(s.runs.map((x) => x.run.id)).toEqual([A]);
    expect(s.skipped).toEqual([]);
  });

  it("metrics2 AC-12: a run file with allowed by and ground values loads them", () => {
    dir = mkdtempSync(join(tmpdir(), "metrics2-source-"));
    putRun(A, [record({ by: "chat", ground: "policy" }), record({ by: "human", ground: "human" })]);
    const run = readRunStrict(dir, A);
    expect(run.gates.map((g) => [g.by, g.ground])).toEqual([
      ["chat", "policy"],
      ["human", "human"],
    ]);
  });

  it("metrics2 AC-12: a gate record whose by or ground holds another value makes the run a skipped run", () => {
    dir = mkdtempSync(join(tmpdir(), "metrics2-source-"));
    putRun(A, [record({ by: "bot" })]);
    putRun(B, [record({ ground: "chat" })]);
    const s = collectStats(dir, new Date("2026-01-03T00:00:00Z"));
    expect(s.runs).toEqual([]);
    expect(s.skipped.map((x) => x.id)).toEqual([A, B]);
    for (const x of s.skipped) expect(x.reason).toMatch(/^run\.json is malformed: gates/);
  });

  it("metrics2 AC-12: a null by is another value too, not an absent one", () => {
    dir = mkdtempSync(join(tmpdir(), "metrics2-source-"));
    putRun(A, [record({ by: null })]);
    const s = collectStats(dir, new Date("2026-01-02T00:00:00Z"));
    expect(s.skipped.map((x) => x.id)).toEqual([A]);
  });
});
