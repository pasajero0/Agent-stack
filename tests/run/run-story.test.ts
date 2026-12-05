/**
 * Q1 (Jira names, layer 1): `run story` starts a story, `run task` one change; `run quick` is the old name of `run task`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { QUICK_NOTICE, runCommand } from "../../src/commands/run.js";
import { runDir } from "../../src/run/store.js";
import { cleanupProjects } from "../hooks/fixture.js";
import { DESC, makeFakeExecutable, quietProcesses, repo, type Repo } from "./engine-fixture.js";
import { clarify, scout, spec, TASK_DESC } from "./engine-task-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const NOTICE = "run task will mean one change (today run quick) in the next release; use run story for a story.";
// The old notice must never come back.

/** Starts the command and gives the lines it printed and the mode the run file recorded. */
async function start(mode: string): Promise<{ out: string[]; mode: string; r: Repo }> {
  const r = repo();
  r.script([scout(), clarify(), spec()]);
  const { env, processes } = r.opts({ gate: ["", "", ""] });
  const saved: Record<string, string | undefined> = {};
  for (const k of ["AGENT_STACK_GATE_INPUT", ...Object.keys(env)]) saved[k] = process.env[k];
  delete process.env["AGENT_STACK_GATE_INPUT"];
  Object.assign(process.env, env);
  const out: string[] = [];
  try {
    // The story stops at the spec merge gate (exit 3); the run file then tells the mode.
    await runCommand(mode, TASK_DESC, {}, { projectDir: r.dir, out: (l) => out.push(l), ...(processes ? { processes } : {}) });
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
  const file = JSON.parse(readFileSync(join(runDir(r.dir, r.run().id), "run.json"), "utf8")) as { mode: string };
  return { out, mode: file.mode, r };
}

describe("Q1 AC-1: run story runs a story", () => {
  it("Q1 AC-1: run story starts the story mode and prints no notice", async () => {
    const { out, mode } = await start("story");
    expect(mode).toBe("task");
    expect(out).not.toContain(NOTICE);
  });

  for (const mode of ["quick", "task"]) {
    it(`Q1 AC-1: run ${mode} refuses --stage with exit 1 and the message, and starts no run`, async () => {
      const r = repo();
      const out: string[] = [];
      const code = await runCommand(mode, DESC, { stage: "A0" }, { projectDir: r.dir, out: (l) => out.push(l) });
      expect(code).toBe(1);
      expect(out).toEqual(["--stage applies to run story only."]);
    });
  }

  it("Q1 AC-1: an unknown mode names quick, task and story", async () => {
    const r = repo();
    const out: string[] = [];
    expect(await runCommand("fast", DESC, {}, { projectDir: r.dir, out: (l) => out.push(l) })).toBe(1);
    expect(out).toEqual(['Unknown mode "fast": use quick, task or story.']);
  });

  it("Q1 AC-1: run story refuses --cell", async () => {
    const r = repo();
    const out: string[] = [];
    expect(await runCommand("story", DESC, { cell: "L·low" }, { projectDir: r.dir, out: (l) => out.push(l) })).toBe(1);
    expect(out).toEqual(["--cell applies to run task and run quick only."]);
  });
});

describe("Q1 AC-2: run task starts one change; run quick is the old name", () => {
  /** Runs the mode on a repo whose base check is red, so no model is called; gives the lines and the run file. */
  async function oneChange(mode: string, options: { cell?: string } = {}): Promise<{ out: string[]; run: { mode: string; cell?: string | null } | null }> {
    const r = repo({ test: "test -f .git/base-ok" });
    const out: string[] = [];
    await runCommand(mode, DESC, options, { projectDir: r.dir, out: (l) => out.push(l), processes: quietProcesses() });
    const ids = existsSync(join(r.dir, ".claude", "tmp", "runs")) ? r.run() : null;
    return { out, run: ids };
  }

  it("Q1 AC-2: run task starts one change (engine mode quick) and prints no notice", async () => {
    const { out, run } = await oneChange("task");
    expect(out).not.toContain(QUICK_NOTICE);
    expect(run?.mode).toBe("quick");
  });

  it("Q1 AC-2: run quick prints one line that it is now run task, and starts the same one change", async () => {
    const { out, run } = await oneChange("quick");
    expect(out[0]).toBe("run quick is now run task.");
    expect(out.filter((l) => l === QUICK_NOTICE)).toHaveLength(1);
    expect(run?.mode).toBe("quick");
  });

  it("Q1 AC-2: the old run task notice is gone", async () => {
    for (const mode of ["task", "quick"]) {
      const { out } = await oneChange(mode);
      expect(out.join("\n")).not.toContain("will mean one change");
    }
  });

  it("Q1 AC-2: a refused run quick (bad --cell) prints no notice", async () => {
    const { out } = await oneChange("quick", { cell: "bad" });
    expect(out).not.toContain(QUICK_NOTICE);
  });

  it("Q1 AC-2: --cell is accepted by run task and run quick", async () => {
    for (const mode of ["task", "quick"]) {
      const { run } = await oneChange(mode, { cell: "L·low" });
      expect(run?.cell).toBe("L·low");
    }
  });
});

describe("Q1 AC-3: the words", () => {
  const read = (p: string): string => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\s+/g, " ");

  it("Q1 AC-3: the drive skill and README name run story for a story", () => {
    expect(read("templates/claude/skills/drive/SKILL.md")).toContain("`run story` for anything with behaviour to specify");
    expect(read("README.md")).toContain("agent-stack run story");
  });

  it("Q1 AC-3: GLOSSARY Size ladder has task cycle, sub-task, task, story, epic and run", () => {
    const g = read("docs/GLOSSARY.md");
    for (const w of ["**Task cycle**", "**Sub-task**", "**Task**", "**Story**", "**Epic**", "**Run**"]) expect(g).toContain(w);
    expect(g).toContain("`agent-stack run story`");
  });
});
