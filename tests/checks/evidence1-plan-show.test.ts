/** evidence1, Task 1: the Show line in plan-check. */
import { mkdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { planCheck } from "../../src/checks/plan-check.js";
import { headSha } from "../../src/adapters/git/git.js";
import { GATES, git, play, put, repo, trail, type Play } from "../runner/cycle-fixtures.js";
import { cleanProjects, copy, type Json } from "../runner/fixtures.js";

afterEach(cleanProjects);

const SPEC = "# Spec\n\n## Criteria\n\n- **AC-1:** the first thing works\n";
const DIR = "docs/specs/ev1";
const NAMES = { all: ["task"], verifying: ["task"], writing: ["task"], faults: {}, showing: true };
const TASK = "## Task 1: change\nWorkflow: task\nCriteria: AC-1\nText: do it\nVerify: pnpm vitest run tests/a.test.ts";

const gates = (): Json => ({
  ...copy(GATES),
  commands: { test: "pnpm test", lint: "sh mark.sh lint" },
  run: { allowedCommands: ["node show.mjs", "node a.mjs", "node b.mjs", "pnpm vitest run", "pnpm test"] },
});

/** A repo with a spec committed; the plan is written after the base, as a writer does. */
function setup(plan: string): { dir: string; base: string } {
  const dir = repo({ gates: gates() });
  mkdirSync(`${dir}/tests`, { recursive: true });
  put(dir, `${DIR}/SPEC.md`, SPEC);
  put(dir, "tests/a.test.ts", "x\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: spec");
  const base = headSha(dir);
  put(dir, `${DIR}/PLAN.md`, plan);
  return { dir, base };
}

const problems = (plan: string): string[] => {
  const { dir, base } = setup(plan);
  const found = planCheck(dir, base, NAMES);
  expect(found.blocked).toEqual([]);
  return found.problems;
};

const withShow = (show: string): string => `# Plan\n\n${show}\n\n${TASK}\n`;

describe("evidence1: the Show line", () => {
  it.each(["Show: node show.mjs", "Show: node show.mjs (exit 1)", "Show: none: a refactor, no visible change"])("evidence1 AC-1: %s is a good Show line", (show) => {
    expect(problems(withShow(show)).filter((p) => p.startsWith("Show"))).toEqual([]);
  });

  it("evidence1 AC-1: a bold or backtick Show line is read, and a Show line in a code fence is not", () => {
    expect(problems(withShow("**Show:** `node show.mjs`"))).toEqual([]);
    expect(problems(withShow("- `Show: node show.mjs`"))).toEqual([]);
    expect(problems(`# Plan\n\nShow: node show.mjs\n\n\`\`\`\nShow: a\nShow: b\n\`\`\`\n\n${TASK}\n`)).toEqual([]);
  });

  it("evidence1 AC-2: a story whose end workflow has no step that runs evidence needs no Show line", async () => {
    const flows = {
      plan: { steps: [{ step: "write", role: "plan-writer" }, { step: "plan-check", run: ["plan-check"] }, { step: "commit" }] },
      task: { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "commit" }] },
      "story-end": { steps: [{ step: "test", run: ["test"] }] },
    };
    const dir = repo({ workflows: flows, gates: gates() });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ "plan-writer": { agent: "claude-code", model: "opus", writes: ["docs"] }, implementer: { agent: "claude-code", model: "sonnet", writes: ["code", "new-tests"] } }));
    put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" }));
    put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: [], end: "story-end", fix: "task", fixes: 1 }));
    put(dir, `${DIR}/SPEC.md`, SPEC);
    put(dir, "tests/a.test.ts", "x\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: spec");
    const write: Play = () => {
      put(dir, `${DIR}/PLAN.md`, `# Plan\n\n${TASK}\n`);
      return { kind: "ok" };
    };
    const { answer } = await play(dir, { "plan-writer": [write] }, { workflow: "plan" });
    expect(trail(answer).find((t) => t.startsWith("plan-check"))).toBe("plan-check#1 ok");
  });

  it("evidence1 AC-7: through a real board whose end workflow runs evidence, a plan with no Show line is red", async () => {
    const flows = {
      plan: { steps: [{ step: "write", role: "plan-writer" }, { step: "plan-check", run: ["plan-check"] }, { step: "commit" }] },
      task: { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "commit" }] },
      "story-end": { steps: [{ step: "evidence", run: ["evidence"] }] },
    };
    const dir = repo({ workflows: flows, gates: gates() });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify({ "plan-writer": { agent: "claude-code", model: "opus", writes: ["docs"] }, implementer: { agent: "claude-code", model: "sonnet", writes: ["code", "new-tests"] } }));
    put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" }));
    put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: [], end: "story-end", fix: "task", fixes: 1 }));
    put(dir, `${DIR}/SPEC.md`, SPEC);
    put(dir, "tests/a.test.ts", "x\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: spec");
    const write: Play = () => {
      put(dir, `${DIR}/PLAN.md`, `# Plan\n\n${TASK}\n`);
      return { kind: "ok" };
    };
    const { answer } = await play(dir, { "plan-writer": [write] }, { workflow: "plan" });
    expect(trail(answer).find((t) => t.startsWith("plan-check"))).toBe("plan-check#1 red");
    const step = answer.kind === "refused" ? undefined : answer.steps.find((s) => s.step === "plan-check");
    expect(step?.reason ?? "").toContain("the plan has no Show line");
  });

  it("evidence1 AC-2: with showing absent a plan with no Show line passes", () => {
    const { dir, base } = setup(`# Plan\n\n${TASK}\n`);
    const { showing: _showing, ...old } = NAMES;
    expect(planCheck(dir, base, old).problems).toEqual([]);
  });

  const CASES: [string, string, string][] = [
    ["no Show line", `# Plan\n\n${TASK}\n`, "the plan has no Show line"],
    ["two Show lines", withShow("Show: node a.mjs\nShow: node b.mjs"), "2 Show lines"],
    ["a Show line inside a task", `# Plan\n\n${TASK}\nShow: node a.mjs\n`, "inside a task"],
    ["an empty Show line", withShow("Show:"), "empty"],
    ["two commands", withShow("Show: node a.mjs && node b.mjs"), "more than one plain command"],
    ["a command the allow list refuses", withShow("Show: curl example.com"), "not allowed"],
    ["a test command", withShow("Show: pnpm vitest run ./tests/a.test.ts"), "test command"],
    ["an exit over 255", withShow("Show: node a.mjs (exit 300)"), "from 0 to 255"],
    ["none with no reason", withShow("Show: none:"), "no reason"],
  ];

  it.each(CASES)("evidence1 AC-7: %s gives one Show line", (_name, plan, part) => {
    const found = problems(plan).filter((p) => p.startsWith("Show: "));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(part);
    expect(problems(plan)).toHaveLength(1);
  });
});
