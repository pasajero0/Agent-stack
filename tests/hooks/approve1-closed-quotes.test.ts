import { afterAll, describe, expect, it } from "vitest";
import { bash, cleanupProjects, deployHarness, runHook, write } from "./fixture.js";

afterAll(cleanupProjects);

const RUN = "r-20261223-101500";
const OPERATOR = { AGENT_STACK_RUN: "", AGENT_STACK_OWNER: "" };

function project(name = "@pasajero_0/agent-stack"): string {
  const dir = deployHarness();
  write(dir, "package.json", JSON.stringify({ name }));
  write(dir, `.claude/tmp/workflow-runs/${RUN}/journal.jsonl`, JSON.stringify({ type: "answer", kind: "done", workflow: "story" }) + "\n");
  return dir;
}

const run = (dir: string, cmd: string, extra: Record<string, unknown> = {}, env: Record<string, string> = OPERATOR) =>
  runHook(dir, "guard-bash.sh", { ...bash(cmd), permission_mode: "auto", ...extra }, env);

const refused = (dir: string, cmd: string) => {
  const r = run(dir, cmd);
  expect(r.code, cmd).toBe(2);
  expect(r.stdout, cmd).toBe("");
};

// The popup word split by double quotes, by single quotes and by a backslash, each behind `timeout 5`.
const SPLIT = [
  `timeout 5 agent-stack accept ${RUN} --pop"up"`,
  `timeout 5 agent-stack accept ${RUN} --pop'up'`,
  `timeout 5 agent-stack accept ${RUN} --pop\\up`,
];
// The form between two echo texts that hold an escaped quote mark.
const ESCAPED = [
  `echo \\"a; agent-stack accept ${RUN} --popup; echo b\\"`,
  `echo \\'a; agent-stack accept ${RUN} --popup; echo b\\'`,
];

describe("approve1 AC-16: quote marks and backslashes do not hide the form", () => {
  it("approve1 AC-16: a popup word split by quote marks or a backslash behind timeout 5 is refused", () => {
    const dir = project();
    for (const cmd of SPLIT) refused(dir, cmd);
  });

  it("approve1 AC-16: a form between two echo texts with an escaped quote mark is refused", () => {
    const dir = project();
    for (const cmd of ESCAPED) refused(dir, cmd);
  });

  it("approve1 AC-7: a subagent gets the old line for these forms, with no popup word", () => {
    const dir = project();
    for (const cmd of [...SPLIT, ...ESCAPED]) {
      const r = run(dir, cmd, { agent_id: "a1" });
      expect(r.code, cmd).toBe(2);
      expect(r.stdout, cmd).toBe("");
      expect(r.stderr, cmd).toContain("only a human runs this, in their own terminal");
      expect(r.stderr, cmd).not.toContain("--popup");
    }
  });

  it("approve1 AC-16: a backslash before a quote mark inside single quotes still only names the form", () => {
    const r = run(project(), `grep -n 'say \\"agent-stack accept ${RUN} --popup' docs`);
    expect(r.code).toBe(0);
    expect(r.stdout).not.toContain('"ask"');
  });

  it("approve1 AC-16: git grep with the form as the quoted value of -O is refused", () => {
    const dir = project();
    for (const cmd of [
      `git grep -O'agent-stack accept ${RUN} --popup' x`,
      `git grep -nO 'agent-stack accept ${RUN} --popup' x`,
      `git grep --open-files-in-pager='agent-stack accept ${RUN} --popup' x`,
      `git grep --open-files-in="agent-stack accept ${RUN} --popup" x`,
    ]) refused(dir, cmd);
  });

  it("approve1 AC-16: sort with the form as the quoted value of --compress-program is refused", () => {
    const dir = project();
    refused(dir, `sort --compress-program='agent-stack accept ${RUN} --popup' x`);
    refused(dir, `sort -S 1 --compress-program "agent-stack accept ${RUN} --popup" x`);
  });

  it("approve1 AC-1: the exact form still asks", () => {
    const r = run(project(), `agent-stack accept ${RUN} --popup`);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('"ask"');
  });
});

// Ways round a quote cut that reads the two kinds of quotes one after the other, or that does not see a shell comment.
const ROUND = [
  `echo a # it's\ntimeout 5 agent-stack accept ${RUN} --popup\n# it's`,
  `echo a # say "hi\ntimeout 5 agent-stack accept ${RUN} --popup\n# bye"`,
  `echo '"'; timeout 5 agent-stack accept ${RUN} --popup; echo '"'`,
  `"eval" 'agent-stack accept ${RUN} --popup'`,
  `echo () { "agent-stack" accept ${RUN} --popup; }; echo`,
];

describe("approve1 AC-16: one cut reads the quoted words as the shell reads them", () => {
  it("approve1 AC-16: a quote mark in a shell comment does not hide the form behind timeout", () => {
    const dir = project();
    refused(dir, ROUND[0]);
    refused(dir, ROUND[1]);
  });

  it("approve1 AC-16: a double quote mark inside single quotes does not hide the form behind timeout", () => {
    refused(project(), ROUND[2]);
  });

  it("approve1 AC-16: eval in double quotes with the form in quotes after it is refused", () => {
    refused(project(), ROUND[3]);
  });

  it("approve1 AC-16: a function named echo whose body holds the form is refused", () => {
    refused(project(), ROUND[4]);
  });

  it("approve1 AC-7: a subagent gets the old line for these ways round, with no popup word", () => {
    const dir = project();
    for (const cmd of ROUND) {
      const r = run(dir, cmd, { agent_id: "a1" });
      expect(r.code, cmd).toBe(2);
      expect(r.stdout, cmd).toBe("");
      expect(r.stderr, cmd).toContain("only a human runs this, in their own terminal");
      expect(r.stderr, cmd).not.toContain("--popup");
    }
  });

  it("approve1 AC-16: a commit message in double quotes with two lines, or with an apostrophe, passes", () => {
    const dir = project();
    for (const cmd of [
      `git commit -m "fix(approve1): refuse more\n\nname agent-stack accept ${RUN} --popup"`,
      `git commit -m "don't let agent-stack accept ${RUN} --popup through"`,
    ]) {
      const r = run(dir, cmd);
      expect(r.code, cmd).toBe(0);
      expect(r.stdout, cmd).not.toContain('"ask"');
    }
  });
});
