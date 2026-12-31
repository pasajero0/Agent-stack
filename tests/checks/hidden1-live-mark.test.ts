/** hidden1 AC-1, AC-12: the base copy holds the mark of the live run, and the texts of the role stay in the store. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { dirtyPaths, headSha } from "../../src/adapters/git/git.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { Answer, CallInfo, RoleAnswer, RoleRequest } from "../../src/runner/types.js";
import { cleanProjects } from "../runner/fixtures.js";
import { cleanFakes, deps, fake } from "../runner/role-fixtures.js";
import { runHook, writeTool } from "../hooks/fixture.js";
import { PLAN, SPEC, cleanHomes, exits, hiddenProject, type HiddenProject } from "./hidden-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
  cleanHomes();
});

const HOOKS = fileURLToPath(new URL("../../templates/claude/hooks", import.meta.url));
const ID = "r-20261230-120000";
const MARKER = "marker-zq7-secret";

/** The real hook files in the project (`.claude` is ignored by git there; the base copy takes it from the folder), and `codeBy` driver in its gates.json. */
function withHooks(p: HiddenProject): void {
  mkdirSync(join(p.dir, ".claude/hooks"), { recursive: true });
  for (const name of readdirSync(HOOKS)) copyFileSync(join(HOOKS, name), join(p.dir, ".claude/hooks", name));
  const file = join(p.dir, ".claude/gates.json");
  writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), codeBy: "driver" }));
}

const info = (warnings: string[]): CallInfo => ({ model: "opus", effort: null, turns: 1, calls: 1, costUsd: 0.1, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings });

/** Every file under `root` (no `.git`), as absolute paths. */
function walk(root: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.name !== ".git")
    .flatMap((e) => (e.isDirectory() ? walk(join(root, e.name)) : e.isFile() ? [join(root, e.name)] : []));
}

const hasMarker = (files: string[]): string[] => files.filter((f) => readFileSync(f, "utf8").includes(MARKER));

async function endRun(p: HiddenProject, callRole: (copy: string, request: RoleRequest) => RoleAnswer): Promise<{ answer: Answer; journal: string }> {
  const journal = join(p.dir, ".agents", "journal", `${ID}.jsonl`);
  const f = fake([]);
  const callRoleIn = (copy: string) => async (request: RoleRequest): Promise<RoleAnswer> => callRole(copy, request);
  const answer = await runWorkflow(
    { projectDir: p.dir, workflow: "story-end", task: { id: ID, text: "end", verify: "" }, reviewBase: headSha(p.dir), story: { plan: PLAN, spec: SPEC }, journal },
    { ...deps(p.dir, f.env), hiddenHome: p.home, callRoleIn },
  );
  return { answer, journal };
}

describe("hidden1 AC-1: the mark of the live run in the base copy", () => {
  it("hidden1 AC-1: spec-gate of the base copy lets the role write a hidden check, and refuses without AGENT_STACK_RUN", async () => {
    const p = hiddenProject();
    withHooks(p);
    const input = (copy: string) => writeTool(join(copy, "tests/hidden/h1-AC-1.sh"));
    const seen: { with?: number; without?: number } = {};
    const { answer } = await endRun(p, (copy) => {
      seen.with = runHook(copy, "spec-gate.sh", input(copy), { AGENT_STACK_RUN: ID }).code;
      // spec-gate reads an empty AGENT_STACK_RUN as unset.
      seen.without = runHook(copy, "spec-gate.sh", input(copy), { AGENT_STACK_RUN: "" }).code;
      mkdirSync(join(copy, "tests/hidden"), { recursive: true });
      writeFileSync(join(copy, "tests/hidden/h1-AC-1.sh"), exits(0));
      return { kind: "ok", report: "done" };
    });
    expect(seen, JSON.stringify(answer)).toEqual({ with: 0, without: 2 });
  });

  it("hidden1 AC-1: the real project holds no lock, no run file and no kept mark after the step", async () => {
    const p = hiddenProject();
    withHooks(p);
    const before = dirtyPaths(p.dir);
    await endRun(p, (copy) => {
      expect(existsSync(join(copy, ".claude/tmp/runs/lock"))).toBe(true);
      expect(JSON.parse(readFileSync(join(copy, `.claude/tmp/workflow-runs/${ID}/run.json`), "utf8"))).toMatchObject({ id: ID, status: "running" });
      mkdirSync(join(copy, "tests/hidden"), { recursive: true });
      writeFileSync(join(copy, "tests/hidden/h1-AC-1.sh"), exits(0));
      return { kind: "ok", report: "done" };
    });
    expect(existsSync(join(p.dir, ".claude/tmp/runs/lock"))).toBe(false);
    expect(existsSync(join(p.dir, `.claude/tmp/workflow-runs/${ID}/run.json`))).toBe(false);
    expect(dirtyPaths(p.dir).filter((f) => !before.includes(f) && f.includes(".claude/tmp/runs"))).toEqual([]);
    expect(walk(p.store).filter((f) => f.endsWith("/lock") || f.endsWith("run.json"))).toEqual([]);
  });
});

describe("hidden1 AC-12: the texts of the role stay in the store", () => {
  it("hidden1 AC-12: a blocked answer gives one line of the program, and its text goes into the store only", async () => {
    const p = hiddenProject();
    const { answer, journal } = await endRun(p, () => ({ kind: "blocked", reason: `cannot go on ${MARKER}`, call: info([]) }));
    const line = `hidden: acceptance-writer stopped (blocked); its text is in ${join(p.store, "answer", "reason.txt")}`;
    expect(answer.kind).toBe("stop");
    expect(JSON.stringify(answer)).toContain(line);
    expect(JSON.stringify(answer)).not.toContain(MARKER);
    expect(readFileSync(join(p.store, "answer", "reason.txt"), "utf8")).toContain(MARKER);
    expect(hasMarker(walk(p.dir))).toEqual([]);
    expect(readFileSync(journal, "utf8")).not.toContain(MARKER);
    expect(hasMarker(walk(p.store)).length).toBeGreaterThan(0);
  });

  it("hidden1 AC-12: a warning of an ok call goes into the store, not into the journal line, the answer or the project", async () => {
    const p = hiddenProject();
    const { answer, journal } = await endRun(p, (copy) => {
      mkdirSync(join(copy, "tests/hidden"), { recursive: true });
      writeFileSync(join(copy, "tests/hidden/h1-AC-1.sh"), exits(0));
      return { kind: "ok", report: "done", call: info([`a warning ${MARKER}`]) };
    });
    expect(JSON.stringify(answer)).not.toContain(MARKER);
    expect(readFileSync(journal, "utf8")).not.toContain(MARKER);
    expect(hasMarker(walk(p.dir))).toEqual([]);
    expect(hasMarker(walk(p.store)).map((f) => f.slice(p.store.length))).toContain("/answer/warnings.txt");
    expect(readFileSync(journal, "utf8")).toContain("opus");
  });
});
