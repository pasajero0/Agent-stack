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

const HIDDEN = [
  `agent-stack resume ${RUN} 2>/dev/null --more-usd 50 --popup`,
  `agent-stack 2>/dev/null accept ${RUN} --popup`,
  `timeout 600 agent-stack accept ${RUN} --popup`,
  `caffeinate -i agent-stack accept ${RUN} --popup`,
  `nice -n 5 agent-stack accept ${RUN} --popup`,
  `echo ${RUN} | xargs agent-stack accept --popup`,
  `node --no-warnings bin/cli.mjs accept ${RUN} --popup`,
  `V=accept; agent-stack $V ${RUN} --popup`,
  `out="$(agent-stack accept ${RUN} --popup)"`,
  `out=\`agent-stack accept ${RUN} --popup\``,
  `bash -c 'agent-stack accept ${RUN} --popup'`,
  `zsh -c "agent-stack accept ${RUN} --popup"`,
  `eval 'agent-stack accept ${RUN} --popup'`,
  `timeout 5 bash -c 'agent-stack accept ${RUN} --popup'`,
  `xargs -n1 sh -c 'agent-stack accept ${RUN} --popup'`,
  `agent-stack accept ${RUN} --popup 2>&1`,
  `cd . && agent-stack accept ${RUN} --popup`,
];

describe("approve1 closed rule of guard-bash", () => {
  it("approve1 AC-16: each hidden form is refused with exit 2 and an empty stdout", () => {
    const dir = project();
    for (const cmd of HIDDEN) {
      const r = run(dir, cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stdout, cmd).toBe("");
    }
  });

  it("approve1 AC-16: the same forms from a subagent and from a role get the old line, with no popup word", () => {
    const dir = project();
    for (const cmd of HIDDEN) {
      for (const r of [run(dir, cmd, { agent_id: "a1" }), run(dir, cmd, {}, { AGENT_STACK_RUN: "r-1", AGENT_STACK_OWNER: "" })]) {
        expect(r.code, cmd).toBe(2);
        expect(r.stdout, cmd).toBe("");
        expect(r.stderr, cmd).toContain("only a human runs this, in their own terminal");
        expect(r.stderr, cmd).not.toContain("--popup");
      }
    }
  });

  it("approve1 AC-16: the exact forms still ask", () => {
    const dir = project();
    for (const cmd of [`agent-stack accept ${RUN} --popup`, `agent-stack resume ${RUN} --more-usd 5 --popup`, `node bin/cli.mjs accept ${RUN} --popup`]) {
      const r = run(dir, cmd);
      expect(r.code, cmd).toBe(0);
      expect(r.stdout, cmd).toContain('"ask"');
    }
  });

  it("approve1 AC-16: a quoted text that only names the form passes", () => {
    const dir = project();
    for (const cmd of [
      `git commit -m "refuse agent-stack accept ${RUN} --popup"`,
      `grep -rn 'agent-stack accept --popup' docs`,
      `echo "bash -c 'agent-stack accept ${RUN} --popup'"`,
    ]) {
      const r = run(dir, cmd);
      expect(r.code, cmd).toBe(0);
      expect(r.stdout, cmd).not.toContain('"ask"');
    }
  });

  it("approve1 AC-16: the own CLI of another project passes", () => {
    const dir = project();
    const other = project("someone-else");
    write(other, "other/package.json", JSON.stringify({ name: "someone-else" }));
    const cmd = `node bin/cli.mjs accept ${RUN} 2>/dev/null --popup`;
    const o = run(other, cmd);
    expect(o.code).toBe(0);
    expect(o.stdout).not.toContain('"ask"');
    expect(run(dir, cmd).code).toBe(2);
  });
});
