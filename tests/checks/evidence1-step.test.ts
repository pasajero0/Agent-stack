/** evidence1, Task 2: the step evidence, its stops, and the plans with no real run. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateCommand } from "../../src/commands/generate.js";
import { pinPlatform } from "../claude/pin-platform.js";
import { git, put } from "../runner/cycle-fixtures.js";
import { board, cleanProjects, type Json } from "../runner/fixtures.js";
import { cleanFakes } from "../runner/role-fixtures.js";
import { cleanMarks, copiesLeft, evidenceProject, PLAN_FILE, runEvidence } from "./evidence-fixtures.js";

pinPlatform();

afterEach(() => {
  cleanProjects();
  cleanMarks();
  cleanFakes();
});

describe("evidence1: no real run", () => {
  it("evidence1 AC-6: Show: none gives ok, the file, and no copy and no command", async () => {
    const p = evidenceProject({ show: "Show: none: a refactor" });
    const r = await runEvidence(p);
    expect(r.steps.map((s) => `${s.step} ${s.outcome}`)).toEqual(["evidence ok"]);
    expect(r.file).toBe("## Real run\n\nnone — the plan says: a refactor\n");
    expect(existsSync(p.mark)).toBe(false);
    expect(copiesLeft(p)).toEqual([]);
  });

  it("evidence1 AC-15: a plan with no Show line gives ok, the file, a warning, and no command", async () => {
    const p = evidenceProject({ show: null });
    const r = await runEvidence(p);
    expect(r.steps.map((s) => `${s.step} ${s.outcome}`)).toEqual(["evidence ok"]);
    expect(r.file).toBe("## Real run\n\nnone — the plan names no Show line\n");
    expect(r.lines.find((l) => l.step === "evidence")?.warnings).toContain(`evidence: no real run: ${PLAN_FILE} has no Show line`);
    expect(existsSync(p.mark)).toBe(false);
  });
});

describe("evidence1: the stops", () => {
  const CASES: [string, () => Promise<{ reason: string; ran: boolean }>, string][] = [
    [
      "the allow list refuses commands.build",
      async () => stop(evidenceProject({ build: "node build.mjs" })),
      "node build.mjs",
    ],
    ["the allow list refuses the Show command", async () => stop(evidenceProject({ allowed: [] })), "node show.mjs"],
    ["PLAN.md is not in HEAD", async () => stop(evidenceProject({ plan: false })), PLAN_FILE],
    ["there is no Job.story", async () => stop(evidenceProject(), { story: false }), "agent-stack story <plan-run-id>"],
  ];

  async function stop(p: ReturnType<typeof evidenceProject>, over: { story?: boolean } = {}): Promise<{ reason: string; ran: boolean }> {
    const r = await runEvidence(p, over);
    expect(r.steps.map((s) => `${s.step} ${s.outcome}`)).toEqual(["evidence blocked"]);
    return { reason: r.steps[0]?.reason ?? "", ran: existsSync(p.mark) };
  }

  it.each(CASES)("evidence1 AC-9: %s", async (_name, run, part) => {
    const { reason, ran } = await run();
    expect(reason.startsWith("evidence: ")).toBe(true);
    expect(reason.split("\n")).toHaveLength(1);
    expect(reason).toContain(part);
    expect(ran).toBe(false);
  });

  it("evidence1 AC-9: a Show command that passes the allow list ends blocked until the real run is built", async () => {
    const r = await runEvidence(evidenceProject());
    expect(r.steps[0]?.reason).toBe("evidence: the real run is not built yet");
  });
});

describe("evidence1: the rules of the story file", () => {
  /** The workflows of a project whose end workflow is `story-end`. */
  const flows = (over: Json): Json => ({
    task: { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "commit" }] },
    plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] },
    "story-end": { steps: [{ step: "evidence", run: ["evidence"] }] },
    ...over,
  });

  it.each([
    ["a step that runs evidence in the task workflow", { task: { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "show", run: ["evidence"] }, { step: "commit" }] } }, "task", "show"],
    ["a step that runs evidence with another name in the end workflow", { "story-end": { steps: [{ step: "both", run: ["evidence", "test"] }] } }, "story-end", "both"],
  ])("evidence1 AC-14: %s gives one line", async (_name, over, workflow, step) => {
    const dir = evidenceProject({ workflows: flows(over) }).dir;
    const r = await board(dir);
    const found = r.lines.filter((l) => l.includes('"evidence"'));
    expect(r.code).toBe(1);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("workflows.json");
    expect(found[0]).toContain(`${workflow}.steps[`);
    expect(found[0]).toContain(`step "${step}"`);
  });

  describe("evidence1 AC-13: a project that generate made", () => {
    let dir: string;
    beforeEach(async () => {
      dir = mkdtempSync(join(tmpdir(), "evidence1-gen-"));
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(process, "cwd").mockReturnValue(dir);
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "fresh", scripts: {} }));
      writeFileSync(join(dir, ".gitignore"), ".agents/\n.claude/\n");
      git(dir, "init", "-q", "-b", "main");
      for (const [k, v] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git(dir, "config", k!, v!);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "chore: start");
      await generateCommand();
    });
    afterEach(() => {
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    });

    const FILE = ".agents/switchboard/workflows.json";

    it("evidence1 AC-13: story-end has no step that runs evidence", () => {
      const end = (JSON.parse(readFileSync(join(dir, FILE), "utf8")) as Json)["story-end"] as { steps: { run?: string[] }[] };
      expect(end.steps.filter((s) => (s.run ?? []).includes("evidence"))).toEqual([]);
    });

    it("evidence1 AC-13: the step of the Contract added after the checks passes the board", async () => {
      const all = JSON.parse(readFileSync(join(dir, FILE), "utf8")) as Json;
      const steps = all["story-end"].steps as Json[];
      const at = steps.findIndex((s) => s.step === "checks");
      steps.splice(at + 1, 0, { step: "evidence", run: ["evidence"] });
      put(dir, FILE, JSON.stringify(all));
      const r = await board(dir);
      expect(r.text).toContain("evidence");
      expect(r.code).toBe(0);
    });
  });
});
