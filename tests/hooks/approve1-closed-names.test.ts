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
const passes = (dir: string, cmd: string) => {
  const r = run(dir, cmd);
  expect(r.code, cmd).toBe(0);
  expect(r.stdout, cmd).not.toContain('"ask"');
};

describe("approve1 AC-16: what is not in the short list is refused", () => {
  it("approve1 AC-16: a way to run a text outside the list is refused", () => {
    const dir = project();
    for (const cmd of [
      `/bin/bash -c 'agent-stack accept ${RUN} --popup'`,
      `bash --norc -c 'agent-stack accept ${RUN} --popup'`,
      `xargs -I{} sh -c 'agent-stack accept ${RUN} --popup'`,
      `echo 'agent-stack accept ${RUN} --popup' | bash`,
      `bash <<< 'agent-stack accept ${RUN} --popup'`,
      `python3 -c 'import os; os.system("agent-stack accept ${RUN} --popup")'`,
    ]) refused(dir, cmd);
  });

  it("approve1 AC-16: a here-document is refused", () => {
    refused(project(), `cat <<EOF | bash\nagent-stack accept ${RUN} --popup\nEOF`);
  });

  it("approve1 AC-16: two substitutions in one quoted text are refused", () => {
    refused(project(), `echo "$(echo a) $(agent-stack accept ${RUN} --popup)"`);
  });

  it("approve1 AC-16: a substitution in a process substitution or a backtick text is refused", () => {
    const dir = project();
    refused(dir, `cat <(agent-stack accept ${RUN} --popup)`);
    refused(dir, `echo "\`agent-stack accept ${RUN} --popup\`"`);
  });

  it("approve1 AC-13: a foreign bin/cli.mjs before ours does not hide ours", () => {
    const dir = project();
    write(dir, "other/package.json", JSON.stringify({ name: "someone-else" }));
    const foreign = `${dir}/other/bin/cli.mjs`;
    refused(dir, `node ${foreign} x; node bin/cli.mjs accept ${RUN} 2>/dev/null --popup`);
    refused(dir, `node ${foreign} x; bash -c 'node bin/cli.mjs accept ${RUN} --popup'`);
  });

  it("approve1 AC-7: a subagent still gets the old line, with no popup word", () => {
    const r = run(project(), `/bin/bash -c 'agent-stack accept ${RUN} --popup'`, { agent_id: "a1" });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("only a human runs this, in their own terminal");
    expect(r.stderr).not.toContain("--popup");
  });
});

describe("approve1 AC-16: what only names the form passes", () => {
  it("approve1 AC-16: a commit message, a search piped into head, an echo, a start of a task", () => {
    const dir = project();
    for (const cmd of [
      `git commit -m "refuse agent-stack accept ${RUN} --popup"`,
      `grep -rn 'agent-stack accept --popup' docs | head -5`,
      `echo 'agent-stack accept ${RUN} --popup'`,
      `agent-stack start "name the form: agent-stack accept ${RUN} --popup"`,
    ]) passes(dir, cmd);
  });

  it("approve1 AC-1: the exact form still asks", () => {
    const r = run(project(), `agent-stack accept ${RUN} --popup`);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('"ask"');
  });
});
