/** Brief 19, part 1: the built-in run name `plan-check`, a hard refusal of a bad PLAN.md before the plan reviewer. */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { planCheck } from "../../src/checks/plan-check.js";
import { headSha } from "../../src/run/adapters/git/git.js";
import { GATES, git, play, put, repo, trail, type Play } from "../runner/cycle-fixtures.js";
import { board, cleanProjects, copy, project, type Json } from "../runner/fixtures.js";

afterEach(cleanProjects);

const SPEC = "# Spec\n\n## Criteria\n\n- **AC-1:** the first thing works\n- **AC-2:** the second thing works\n";
const DIR = "docs/specs/x1";
const VERIFY_FAULT = 'the workflow "epic" does not run task-verify, so the Verify of a task would never run';
const NAMES = { all: ["task", "docs", "epic", "gated", "bare"], verifying: ["task", "docs", "gated", "bare"], writing: ["task", "gated", "bare"], faults: { epic: [VERIFY_FAULT], gated: ['the workflow "gated" has a gate in gates.json (after plan), and a story starts it with no accepted run'], bare: ['the workflow "bare" has no commit step, so the work of a task is never committed'] } };

/** gates.json whose allow list takes the commands of the plans below. */
const gates = (): Json => ({ ...copy(GATES), run: { allowedCommands: ["pnpm vitest run", "pnpm test", "grep", "true"] } });

interface Fields {
  workflow?: string;
  criteria?: string;
  text?: string;
  verify?: string;
}

/** One task of a PLAN.md in the form of the plan-writer; a field that is `undefined` is left out. */
function task(n: number, f: Fields): string {
  const lines = [`## Task ${n}: change ${n}`];
  if (f.workflow !== undefined) lines.push(`Workflow: ${f.workflow}`);
  if (f.criteria !== undefined) lines.push(`Criteria: ${f.criteria}`);
  if (f.text !== undefined) lines.push(`Text: ${f.text}`);
  if (f.verify !== undefined) lines.push(`Verify: ${f.verify}`);
  return lines.join("\n");
}

const GOOD1: Fields = { workflow: "task", criteria: "AC-1", text: "do it", verify: "pnpm vitest run tests/a.test.ts" };
const GOOD2: Fields = { workflow: "task", criteria: "AC-2", text: "write it", verify: "grep -q second docs/b.md" };

/** A repo with a spec committed and a folder that exists; `plan` is written after the base, as a writer does. */
function setup(plan: string | null, spec: string | null = SPEC): { dir: string; base: string } {
  const dir = repo({ gates: gates() });
  mkdirSync(`${dir}/tests/line`, { recursive: true });
  put(dir, "tests/line/keep.txt", "keep\n");
  if (spec !== null) put(dir, `${DIR}/SPEC.md`, spec);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: spec");
  const base = headSha(dir);
  if (plan !== null) put(dir, `${DIR}/PLAN.md`, `# Plan\n\n${plan}\n`);
  return { dir, base };
}

const check = (plan: string | null, spec: string | null = SPEC): string[] => {
  const { dir, base } = setup(plan, spec);
  return planCheck(dir, base, NAMES).problems;
};

const two = (...tasks: Fields[]): string => tasks.map((t, i) => task(i + 1, t)).join("\n\n");

const STEP_PLAN: Json = {
  plan: {
    attempts: 3,
    steps: [
      { step: "write", role: "plan-writer" },
      { step: "plan-check", run: ["plan-check"], onRed: "write" },
      { step: "review", role: "plan-reviewer", onRed: "write" },
      { step: "commit" },
    ],
  },
  "task": { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "commit" }] },
  docs: { steps: [{ step: "checks", run: ["task-verify"] }, { step: "commit" }] },
};
const STEP_ROLES: Json = {
  "plan-writer": { agent: "claude-code", model: "opus", writes: ["docs"] },
  "plan-reviewer": { agent: "claude-code", model: "opus", writes: [] },
  implementer: { agent: "claude-code", model: "sonnet", writes: ["code", "new-tests"] },
};

function planRepo2(spec: string): string {
  const dir = repo({ workflows: STEP_PLAN, gates: gates() });
  put(dir, ".agents/switchboard/roles.json", JSON.stringify(STEP_ROLES));
  put(dir, `${DIR}/SPEC.md`, spec);
  put(dir, "tests/line/keep.txt", "keep\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: spec");
  return dir;
}

const planWriter =
  (dir: string, plan: string): Play =>
  () => {
    put(dir, `${DIR}/PLAN.md`, `# Plan\n\n${plan}\n`);
    return { kind: "ok" };
  };

describe("brief 19: plan-check finds the PLAN.md of the run", () => {
  it("a good plan of two tasks gives no problem", () => {
    expect(check(two(GOOD1, GOOD2))).toEqual([]);
  });

  it("no PLAN.md written or changed by the run is a problem", () => {
    const problems = check(null);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("PLAN.md");
  });

  it("a PLAN.md committed before the run is not the plan of the run", () => {
    const { dir } = setup(two(GOOD1, GOOD2));
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "docs: old plan");
    expect(planCheck(dir, headSha(dir), NAMES).problems).toEqual([expect.stringContaining("PLAN.md")]);
  });

  it("two PLAN.md files changed by the run are a problem that names both", () => {
    const { dir, base } = setup(two(GOOD1, GOOD2));
    put(dir, "docs/specs/x2/PLAN.md", two(GOOD1));
    put(dir, "docs/specs/x2/SPEC.md", SPEC);
    const problems = planCheck(dir, base, NAMES).problems;
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("docs/specs/x1/PLAN.md");
    expect(problems[0]).toContain("docs/specs/x2/PLAN.md");
  });

  it("a missing SPEC.md beside the plan is a problem", () => {
    const problems = check(two(GOOD1, GOOD2), null);
    expect(problems).toEqual([expect.stringContaining("SPEC.md")]);
  });
});

describe("brief 19: plan-check reads the tasks", () => {
  it("a plan with no task heading is a problem", () => {
    const problems = check("Just some words, no task.");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("no task");
  });

  it.each([
    ["Workflow", { ...GOOD1, workflow: undefined }],
    ["Criteria", { ...GOOD1, criteria: undefined }],
    ["Verify", { ...GOOD1, verify: undefined }],
    ["Workflow", { ...GOOD1, workflow: "" }],
    ["Criteria", { ...GOOD1, criteria: "" }],
    ["Verify", { ...GOOD1, verify: "" }],
  ])("a task with no %s, or an empty one, is a problem that names the field", (field, bad) => {
    const problems = check(two(bad, GOOD2));
    expect(problems.some((p) => p.startsWith("Task 1:") && p.includes(`${field}:`))).toBe(true);
  });

  it("a Workflow that the switchboard has not is a problem that names the workflows it has", () => {
    const problems = check(two({ ...GOOD1, workflow: "tsak-cycle" }, GOOD2));
    expect(problems).toEqual([expect.stringMatching(/^Task 1: Workflow "tsak-cycle" is not a workflow.*task, docs, epic/)]);
  });

  it("a Criteria id that the spec does not have is a problem", () => {
    const problems = check(two({ ...GOOD1, criteria: "AC-1, AC-9" }, GOOD2));
    expect(problems).toEqual([expect.stringMatching(/^Task 1: Criteria names AC-9, which the spec does not have/)]);
  });

  it("a criterion of the spec that is in no task is a problem", () => {
    const problems = check(two(GOOD1));
    expect(problems).toEqual([expect.stringMatching(/AC-2.*in no task/)]);
  });

  it("the fields may be bold, in a list, and the Verify may be in backticks", () => {
    const plan = [
      "## Task 1: a",
      "- **Workflow:** task",
      "- **Criteria:** AC-1",
      "- **Text:** do it",
      "- **Verify:** `pnpm vitest run tests/a.test.ts`",
      "",
      task(2, GOOD2),
    ].join("\n");
    expect(check(plan)).toEqual([]);
  });
});

describe("brief 19: plan-check judges each Verify", () => {
  const verifyOf = (verify: string): string[] => check(two({ ...GOOD1, verify }, GOOD2));

  it("a verify that cannot fail is a problem that names the pattern", () => {
    expect(verifyOf("pnpm vitest run tests/a.test.ts || true")).toContainEqual(expect.stringMatching(/^Task 1: .*cannot fail \(\|\| true\)/));
  });

  it.each([["&&", "pnpm vitest run a.test.ts && pnpm vitest run b.test.ts"], [";", "pnpm vitest run a.test.ts; pnpm vitest run b.test.ts"], ["|", "pnpm vitest run a.test.ts | grep ok"], ["||", "pnpm vitest run a.test.ts || grep x a.txt"]])(
    "a verify with %s is more than one plain command",
    (op, verify) => {
      expect(verifyOf(verify)).toContainEqual(expect.stringMatching(new RegExp(`^Task 1: .*more than one plain command.*${op.replace(/\|/g, "\\|")}`)));
    },
  );

  it("S3: only the first line of a Verify is the command; a note on the next line is ignored", () => {
    const plan = [task(1, { ...GOOD1, verify: undefined }), "Verify: pnpm vitest run tests/a.test.ts", "(red before the task, green after it)", "", task(2, GOOD2)].join("\n");
    expect(check(plan)).toEqual([]);
  });

  it("an operator inside quotes is not a second command", () => {
    expect(verifyOf('pnpm vitest run tests/a.test.ts -t "a && b; c | d"')).toEqual([]);
  });

  it("a command that the allow list does not take is a problem", () => {
    expect(verifyOf("make tests/a.test.ts")).toContainEqual(expect.stringMatching(/^Task 1: Verify "make tests\/a.test.ts" is not allowed/));
  });

  it("a verify that names no file is a problem", () => {
    expect(verifyOf("pnpm vitest run")).toContainEqual(expect.stringMatching(/^Task 1: Verify "pnpm vitest run" names no file/));
  });

  it("a verify that runs a whole folder is a problem that says what to do", () => {
    expect(verifyOf("pnpm vitest run tests/line")).toContain('Task 1: Verify "pnpm vitest run tests/line" runs the folder tests/line; name its test file');
  });

  it("a file that does not exist yet is fine: the task writes it", () => {
    expect(verifyOf("pnpm vitest run tests/line/new-thing.test.ts")).toEqual([]);
  });
});

describe("brief 19: plan-check lists every problem, not only the first", () => {
  it("two problems in two tasks are both in the answer, in the order of the plan", () => {
    const problems = check(two({ ...GOOD1, verify: "pnpm vitest run tests/line" }, { ...GOOD2, workflow: "nope" }));
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^Task 1:/);
    expect(problems[1]).toMatch(/^Task 2:/);
  });

  it("several problems of one task are all there", () => {
    const problems = check(two({ workflow: "nope", criteria: "AC-1, AC-7", text: "do it", verify: "pnpm vitest run" }, GOOD2));
    expect(problems.filter((p) => p.startsWith("Task 1:"))).toHaveLength(3);
  });
});

describe("brief 19: plan-check as a step of a workflow", () => {
  const PLAN: Json = {
    plan: {
      attempts: 3,
      steps: [
        { step: "write", role: "plan-writer" },
        { step: "plan-check", run: ["plan-check"], onRed: "write" },
        { step: "review", role: "plan-reviewer", onRed: "write" },
        { step: "commit" },
      ],
    },
    // The workflows that the tasks of a plan name.
    "task": { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "commit" }] },
    docs: { steps: [{ step: "checks", run: ["task-verify"] }, { step: "commit" }] },
  };
  const ROLES: Json = {
    "plan-writer": { agent: "claude-code", model: "opus", writes: ["docs"] },
    "plan-reviewer": { agent: "claude-code", model: "opus", writes: [] },
    implementer: { agent: "claude-code", model: "sonnet", writes: ["code", "new-tests"] },
  };

  it("plan-check needs no command in gates.json, and the board accepts it", async () => {
    const r = await board(project({ workflows: PLAN, roles: ROLES, gates: { commands: {} } }));
    expect(r.code, r.text).toBe(0);
  });

  it("a name that is not built in is still checked against gates.json", async () => {
    const bad = copy(PLAN);
    bad["plan"].steps[1].run = ["plan-chek"];
    const r = await board(project({ workflows: bad, roles: ROLES, gates: { commands: {} } }));
    expect(r.code).toBe(1);
  });

  it("the workflow that uses only built-in names does not need a gates.json at all", async () => {
    const r = await board(project({ workflows: PLAN, roles: ROLES, gates: null }));
    expect(r.code, r.text).toBe(0);
  });

  /** A repo with the plan workflow, a spec, and a writer that writes the given plans, one for each call. */
  function planRepo(): string {
    const dir = repo({ workflows: PLAN, gates: gates() });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify(ROLES));
    put(dir, `${DIR}/SPEC.md`, SPEC);
    put(dir, "tests/line/keep.txt", "keep\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: spec");
    return dir;
  }

  const writer =
    (dir: string, plan: string): Play =>
    () => {
      put(dir, `${DIR}/PLAN.md`, `# Plan\n\n${plan}\n`);
      return { kind: "ok" };
    };

  it("a bad plan goes back to the writer with the reasons; the good one reaches the review", async () => {
    const dir = planRepo();
    const bad = two({ ...GOOD1, verify: "pnpm vitest run tests/line" });
    const { answer, calls } = await play(dir, { "plan-writer": [writer(dir, bad), writer(dir, two(GOOD1, GOOD2))] }, { workflow: "plan" });
    expect(answer.kind, JSON.stringify(answer, null, 1)).toBe("done");
    expect(trail(answer)).toEqual(["write#1 ok", "plan-check#1 red", "write#2 ok", "plan-check#2 ok", "review#2 ok", "commit#2 ok"]);
    expect(calls.map((c) => c.name)).toEqual(["plan-writer", "plan-writer", "plan-reviewer"]);
    expect(calls[1]!.feedback).toContain('Task 1: Verify "pnpm vitest run tests/line" runs the folder tests/line; name its test file');
    expect(calls[2]!.feedback).toBeNull();
  });

  it("a plan that stays bad ends the run at the attempts, and the reviewer is never called", async () => {
    const dir = planRepo();
    const bad = two({ ...GOOD1, workflow: "nope" }, GOOD2);
    const { answer, calls } = await play(dir, { "plan-writer": [writer(dir, bad), writer(dir, bad), writer(dir, bad)] }, { workflow: "plan" });
    expect(answer.kind).toBe("stop");
    if (answer.kind === "stop") expect(answer.name).toBe("attempts-used");
    expect(calls.some((c) => c.name === "plan-reviewer")).toBe(false);
  });

  it("the reasons of two problems reach the writer, one line each", async () => {
    const dir = planRepo();
    const bad = two({ ...GOOD1, workflow: "nope" }, { ...GOOD2, workflow: "nope", verify: "pnpm vitest run" });
    const { calls } = await play(dir, { "plan-writer": [writer(dir, bad), writer(dir, two(GOOD1, GOOD2))] }, { workflow: "plan" });
    const lines = calls[1]!.feedback!.split("\n").filter((l) => l.startsWith("Task "));
    expect(lines.filter((l) => l.startsWith("Task 1:"))).toHaveLength(1);
    expect(lines.filter((l) => l.startsWith("Task 2:"))).toHaveLength(2);
  });

  it("the retry: attempt 1 writes a stray PLAN.md, attempt 2 writes the right one, and the step is green", async () => {
    const dir = planRepo();
    const stray: Play = () => {
      put(dir, "docs/stray/PLAN.md", two(GOOD1, GOOD2));
      return { kind: "ok" };
    };
    const { answer } = await play(dir, { "plan-writer": [stray, writer(dir, two(GOOD1, GOOD2))] }, { workflow: "plan" });
    expect(trail(answer)).toEqual(["write#1 ok", "plan-check#1 red", "write#2 ok", "plan-check#2 ok", "review#2 ok", "commit#2 ok"]);
  });
});

describe("brief 24 item 2: Criteria: none", () => {
  const DOCS: Fields = { workflow: "docs", criteria: "none", text: "state the facts", verify: "grep -q second docs/b.md" };
  const ALL: Fields = { ...GOOD1, criteria: "AC-1, AC-2" };

  it("a docs task with Criteria: none is no problem", () => {
    expect(check(two(ALL, DOCS))).toEqual([]);
  });

  it("none is read as the word alone: any case, a full stop, backticks", () => {
    for (const c of ["None", "none.", "`none`"]) expect(check(two(ALL, { ...DOCS, criteria: c }))).toEqual([]);
  });

  it("a task of a workflow that writes code with Criteria: none is a problem that says what to write", () => {
    const p = check(two(ALL, { ...GOOD1, criteria: "none" }));
    expect(p).toEqual([expect.stringMatching(/^Task 2: Criteria: none .*writes code or tests.*name the criterion ids/)]);
  });

  it("a criterion that only a docs task names is a problem that names the criterion and what to do", () => {
    const p = check(two(GOOD1, { ...DOCS, criteria: "AC-2" }));
    expect(p).toEqual([expect.stringMatching(/^Criterion AC-2 .*only .*Task 2.*writes no code or tests.*no test of it can exist.*Criteria: none/)]);
  });

  it("a criterion that a code task and a docs task both name is fine", () => {
    expect(check(two(ALL, { ...DOCS, criteria: "AC-2" }))).toEqual([]);
  });

  it("the form that the plan-writer text names for a docs task is accepted", () => {
    const text = readFileSync(join(import.meta.dirname, "../../templates/claude/agents/plan-writer.md"), "utf-8");
    const form = /(?<=`)Criteria: none(?=`)/.exec(text)?.[0];
    expect(form, "plan-writer.md names no `Criteria: none`").toBeDefined();
    expect(check(two(ALL, { ...DOCS, criteria: form!.replace("Criteria: ", "") }))).toEqual([]);
  });

  it("the line of a criterion that only docs tasks name says what an older spec needs: BLOCKED, and a human moves it to ## Documents", () => {
    const p = check(two(GOOD1, { ...DOCS, criteria: "AC-2" }));
    expect(p[0]).toContain("BLOCKED");
    expect(p[0]).toContain("## Documents");
  });

  it("the hint of a task with no criterion id also names none", () => {
    expect(check(two({ ...GOOD1, criteria: "see the spec" }, GOOD2))).toContainEqual(expect.stringMatching(/Task 1: Criteria: names no criterion id.*none/));
  });

  it("a criterion in no task is still the old line", () => {
    expect(check(two({ ...GOOD1, criteria: "AC-1" }, DOCS))).toEqual(["Criterion AC-2 of the spec is in no task"]);
  });

  it("none with a workflow that does not exist gives only the workflow problem", () => {
    expect(check(two(ALL, { ...DOCS, workflow: "nope" }))).toEqual([expect.stringContaining('Workflow "nope" is not a workflow')]);
  });
});

describe("brief 19 review W1, W2, S8: the words of a Verify", () => {
  const verifyOf = (verify: string): string[] => check(two({ ...GOOD1, verify }, GOOD2));

  it("W1: a folder in quotes is still a folder", () => {
    expect(verifyOf('pnpm vitest run "tests/line"')).toContainEqual(expect.stringContaining("runs the folder tests/line"));
    expect(verifyOf("pnpm vitest run 'tests/line'")).toContainEqual(expect.stringContaining("runs the folder tests/line"));
  });

  it("W1: the value of --config is no test file", () => {
    expect(verifyOf("pnpm vitest run --config vitest.config.ts")).toContainEqual(expect.stringContaining("names no file"));
  });

  it("W1: the value of -t is no test file", () => {
    expect(verifyOf("pnpm vitest run -t foo.bar")).toContainEqual(expect.stringContaining("names no file"));
  });

  it("W1: a test file with a -t name is fine", () => {
    expect(verifyOf("pnpm vitest run tests/a.test.ts -t foo.bar")).toEqual([]);
  });

  it.each(["--passWithNoTests", "--pass-with-no-tests"])("W1: %s makes a verify that cannot fail when its file is missing", (flag) => {
    expect(verifyOf(`pnpm vitest run tests/a.test.ts ${flag}`)).toContainEqual(expect.stringMatching(/Task 1: .*cannot fail.*(passWithNoTests|pass-with-no-tests)/));
  });

  it("W2: the words of the allow-list prefix are no paths: `pnpm test test/foo.test.ts` passes when a test/ folder exists", () => {
    const { dir, base } = setup(two({ ...GOOD1, verify: "pnpm test test/foo.test.ts" }, GOOD2));
    put(dir, "test/keep.txt", "keep\n");
    expect(planCheck(dir, base, NAMES).problems).toEqual([]);
  });

  it("W2: a word with no slash and no dot is not judged as a path", () => {
    expect(verifyOf("pnpm vitest run tests/a.test.ts --reporter verbose")).toEqual([]);
  });

  it.each([["$( )", "pnpm vitest run tests/a.test.ts $(rm x)"], ["backticks", "pnpm vitest run tests/a.test.ts `rm x`"], ["&", "pnpm vitest run tests/a.test.ts & rm x"], ["$( ) in double quotes", 'pnpm vitest run tests/a.test.ts "$(rm x)"']])(
    "S8: %s in a verify is a problem",
    (_name, verify) => {
      expect(verifyOf(verify).filter((p) => p.startsWith("Task 1:")).length).toBeGreaterThan(0);
    },
  );
});

describe("brief 19 review W3, S1, S3: the parser", () => {
  const plan = (lines: string[]): string[] => check(`${lines.join("\n")}\n\n${task(2, GOOD2)}`);

  it("W3: a fenced `# x` line and a `### Files` heading inside a Text do not end the task or start a field", () => {
    const lines = ["## Task 1: a", "Workflow: task", "Criteria: AC-1", "Text: do it", "```", "# x", "Verify: not this one", "```", "### Files", "- a.ts", "Verify: pnpm vitest run tests/a.test.ts"];
    expect(plan(lines)).toEqual([]);
  });

  it("W3: a heading of two hashes still ends the task", () => {
    const lines = ["## Task 1: a", "Workflow: task", "Criteria: AC-1", "## Notes", "Verify: pnpm vitest run tests/a.test.ts"];
    expect(plan(lines)).toContainEqual(expect.stringContaining("Task 1: Verify: is missing"));
  });

  it("W3: a Verify in a code fence is read", () => {
    const lines = ["## Task 1: a", "Workflow: task", "Criteria: AC-1", "Text: do it", "Verify:", "```", "pnpm vitest run tests/a.test.ts", "```"];
    expect(plan(lines)).toEqual([]);
  });

  it("S1: a name that is not a criterion id (ADR-0002) is no criterion", () => {
    expect(check(two({ ...GOOD1, criteria: "AC-1 (see ADR-0002)" }, GOOD2))).toEqual([]);
  });

  it("S1: an AC id that the spec lacks is still named", () => {
    expect(check(two({ ...GOOD1, criteria: "AC-1, AC-9" }, GOOD2))).toEqual([expect.stringContaining("AC-9")]);
  });

  it("S3: a field label in backticks is read", () => {
    const lines = ["## Task 1: a", "- `Workflow:` task", "`Criteria`: AC-1", "`Text:` do it", "`Verify:` `pnpm vitest run tests/a.test.ts`"];
    expect(plan(lines)).toEqual([]);
  });

  it("S3: a full stop after the workflow name is no part of it", () => {
    expect(check(two({ ...GOOD1, workflow: "task." }, GOOD2))).toEqual([]);
    expect(check(two({ ...GOOD1, workflow: "`task`." }, GOOD2))).toEqual([]);
  });
});

describe("brief 19 review W4: only a PLAN.md with a SPEC.md beside it is the plan", () => {
  it("a stray PLAN.md with no spec beside it is ignored", () => {
    const { dir, base } = setup(two(GOOD1, GOOD2));
    put(dir, "docs/stray/PLAN.md", "# a note, not a plan\n");
    expect(planCheck(dir, base, NAMES).problems).toEqual([]);
  });

  it("when no PLAN.md has a SPEC.md beside it, the problem says where it must be", () => {
    const { dir, base } = setup(null);
    put(dir, "docs/stray/PLAN.md", two(GOOD1, GOOD2));
    expect(planCheck(dir, base, NAMES).problems).toEqual([expect.stringContaining("PLAN.md must be beside the SPEC.md")]);
  });
});

describe("brief 19 review W5: a fault of the environment is blocked, not a red plan", () => {
  it("a good plan has nothing blocked and no problem", () => {
    const { dir, base } = setup(two(GOOD1, GOOD2));
    expect(planCheck(dir, base, NAMES)).toEqual({ blocked: [], problems: [] });
  });

  it("a spec with no AC id is blocked: the writer cannot fix it", () => {
    const { dir, base } = setup(two(GOOD1, GOOD2), "# Spec\n\nNo criteria here.\n");
    const r = planCheck(dir, base, NAMES);
    expect(r.blocked).toEqual([expect.stringContaining("no criterion id")]);
    expect(r.problems).toEqual([]);
  });

  it("an allow list that cannot be read (gates.json is not JSON) is blocked", () => {
    const { dir, base } = setup(two(GOOD1, GOOD2));
    put(dir, ".claude/gates.json", "{ not json");
    const r = planCheck(dir, base, NAMES);
    expect(r.blocked.length).toBeGreaterThan(0);
    expect(r.blocked[0]).toContain("allow list");
    expect(r.problems).toEqual([]);
  });

  it("as a step: a blocked check is the stop `blocked`, and the writer is not called again", async () => {
    const dir = planRepo2("# Spec\n\nNo criteria here.\n");
    const { answer, calls } = await play(dir, { "plan-writer": [planWriter(dir, two(GOOD1, GOOD2)), planWriter(dir, two(GOOD1, GOOD2))] }, { workflow: "plan" });
    expect(answer.kind).toBe("stop");
    if (answer.kind === "stop") expect(answer.name).toBe("blocked");
    expect(calls.filter((c) => c.name === "plan-writer")).toHaveLength(1);
  });
});

describe("brief 19 review S6: a task runs in a workflow that runs its Verify", () => {
  it("Workflow: epic is refused, with the workflows that run task-verify", () => {
    const problems = check(two({ ...GOOD1, workflow: "epic" }, GOOD2));
    expect(problems).toEqual([expect.stringMatching(/^Task 1: the workflow "epic" does not run task-verify.*task, docs/)]);
  });

  it("story1 AC-13: a workflow with a gate, or with no commit step, is refused with the reason of the switchboard", () => {
    expect(check(two({ ...GOOD1, workflow: "gated" }, GOOD2))).toEqual(['Task 1: the workflow "gated" has a gate in gates.json (after plan), and a story starts it with no accepted run']);
    expect(check(two({ ...GOOD1, workflow: "bare" }, GOOD2))).toEqual(['Task 1: the workflow "bare" has no commit step, so the work of a task is never committed']);
  });

  it("a workflow that runs task-verify is fine", () => {
    expect(check(two({ ...GOOD1, criteria: "AC-1, AC-2" }, { ...GOOD2, workflow: "docs", criteria: "none" }))).toEqual([]);
  });
});

describe("brief 24 item 2: `writing` comes from the writes of the roles, never from the name", () => {
  const STEPS = (role: string): Json[] => [{ step: "write", role }, { step: "checks", run: ["task-verify"] }, { step: "commit" }];
  const BOARD: Json = {
    plan: { attempts: 1, steps: [{ step: "write", role: "plan-writer" }, { step: "plan-check", run: ["plan-check"] }, { step: "commit" }] },
    // A workflow named docs whose role writes code, and one named notes whose role writes docs only.
    docs: { steps: STEPS("coder") },
    notes: { steps: STEPS("scribe") },
  };
  const ROLES6: Json = {
    "plan-writer": { agent: "claude-code", model: "opus", writes: ["docs"] },
    coder: { agent: "claude-code", model: "sonnet", writes: ["code", "new-tests"] },
    scribe: { agent: "claude-code", model: "sonnet", writes: ["docs"] },
  };

  async function verdict(tasks: Fields[]): Promise<string> {
    const dir = repo({ workflows: BOARD, gates: gates() });
    put(dir, ".agents/switchboard/roles.json", JSON.stringify(ROLES6));
    put(dir, `${DIR}/SPEC.md`, SPEC);
    put(dir, "tests/line/keep.txt", "keep\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: spec");
    const plan: Play = () => (put(dir, `${DIR}/PLAN.md`, `# Plan\n\n${two(...tasks)}\n`), { kind: "ok" });
    const { answer } = await play(dir, { "plan-writer": [plan] }, { workflow: "plan" });
    return trail(answer).find((t) => t.startsWith("plan-check")) ?? "";
  }

  it("a workflow named docs that writes code takes criteria and refuses none", async () => {
    expect(await verdict([{ ...GOOD1, workflow: "docs", criteria: "AC-1, AC-2" }])).toBe("plan-check#1 ok");
    expect(await verdict([{ ...GOOD1, workflow: "docs", criteria: "none" }])).toBe("plan-check#1 red");
  });

  it("a workflow named notes that writes docs only takes none, and no criterion that only it names", async () => {
    expect(await verdict([{ ...GOOD1, workflow: "notes", criteria: "none" }, { ...GOOD2, workflow: "docs", criteria: "AC-1, AC-2" }])).toBe("plan-check#1 ok");
    expect(await verdict([{ ...GOOD1, workflow: "notes", criteria: "AC-1, AC-2" }])).toBe("plan-check#1 red");
  });
});
