import { afterAll, describe, expect, it } from "vitest";
import { bash, cleanupProjects, deployHarness, runHook } from "./fixture.js";

afterAll(cleanupProjects);

const OPERATOR = { AGENT_STACK_RUN: "", AGENT_STACK_OWNER: "" };
const ask = (dir: string, cmd: string) => runHook(dir, "guard-bash.sh", { ...bash(cmd), permission_mode: "auto" }, OPERATOR);

// Each message holds `eval` or `sh … -c` as a word, not as a call: the old hook opened such a command and refused it.
const MESSAGES = [
  "fix(guard): eval; agent-stack accept r-20261223-101500 --popup; done",
  "explain bash -c (agent-stack resume r-20261223-101500 --popup --more-usd 1) in the shell",
  "the zsh -c form | agent-stack accept r-20261223-101500 --popup",
];

describe("approve1 AC-13: a message that names a popup form", () => {
  it.each(MESSAGES)("approve1 AC-13: a git commit message that names a popup form after a semicolon, a bracket or a pipe passes: %s", (msg) => {
    const dir = deployHarness();
    const r = ask(dir, `git commit -m "${msg}"`);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
  });

  it("approve1 AC-13: a popup form inside bash -c, sh -c and eval stays refused", () => {
    const dir = deployHarness();
    for (const cmd of [`bash -c 'agent-stack accept r-20261223-101500 --popup'`, `ls; sh -c "agent-stack accept r-20261223-101500 --popup"`, `eval 'agent-stack accept r-20261223-101500 --popup'`]) {
      const r = ask(dir, cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stdout, cmd).toBe("");
    }
  });
});
