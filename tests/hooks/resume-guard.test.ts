/**
 * Brief 20: `agent-stack resume` with `--allow-test` or `--accept-norm` is a decision of a human, and only a human runs it
 * (guard-bash, same forms as `accept`). `resume` with neither is for anyone.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bash, cleanupProjects, deployHarness, runHook, write } from "./fixture.js";

let dir: string;
beforeAll(() => {
  dir = deployHarness();
  write(dir, "package.json", JSON.stringify({ name: "@pasajero_0/agent-stack" }));
});
afterAll(cleanupProjects);

const cmd = (c: string) => runHook(dir, "guard-bash.sh", bash(c));

describe("guard-bash: a human decision of `agent-stack resume`", () => {
  it.each([
    "agent-stack resume r-20261216-100000 --allow-test a.test.ts",
    "agent-stack resume --allow-test a.test.ts r-20261216-100000",
    "agent-stack resume r-20261216-100000 --accept-norm \"the file is one table\"",
    "agent-stack resume r-20261216-100000 --comment \"x\" --accept-norm \"y\"",
    "agent-stack resume r-20261216-100000 --allow-test=a.test.ts",
    "pnpm dlx agent-stack resume r-20261216-100000 --allow-test a.test.ts",
    "node ./bin/cli.mjs resume r-20261216-100000 --accept-norm why",
    "pnpm test; agent-stack resume r-20261216-100000 --allow-test a.test.ts",
    "env -u CLAUDECODE agent-stack accept r-20261216-100000",
    "env -i agent-stack accept r-20261216-100000",
    "env --unset=CLAUDECODE agent-stack accept r-20261216-100000",
    "env -u CLAUDECODE -u OTHER agent-stack resume r-20261216-100000 --allow-test a.test.ts",
    "env -i FOO=1 agent-stack resume r-20261216-100000 --accept-norm why",
    "agent-stack resume r-20261216-100000 --allow-test a.test.ts --help",
    "agent-stack resume r-20261216-100000 --accept-norm why -h",
    "agent-stack resume r-20261216-100000 --allow-test a.test.ts --dry-run",
  ])("blocks %s", (c) => {
    const r = cmd(c);
    expect(r.code, r.stderr).toBe(2);
    expect(r.stderr).toContain("only a human runs this, in their own terminal");
  });

  it("says what these options are, and not the words of accept", () => {
    const r = cmd("agent-stack resume r-20261216-100000 --accept-norm why");
    expect(r.stderr).toContain("a decision of a human on a stopped run");
    expect(r.stderr).not.toContain("the acceptance mark");
    expect(r.stderr).toContain("Ask the human to run: agent-stack resume r-20261216-100000 --accept-norm");
  });

  it.each([
    "agent-stack resume r-20261216-100000",
    "agent-stack resume r-20261216-100000 --comment \"the key is K1\"",
    "agent-stack resume r-20261216-100000 --comment \"do not use --allow-test here\"",
    "agent-stack resume --help",
    "agent-stack accept --help",
    "env -u CLAUDECODE pnpm test",
    "env -i echo agent-stack accept r-1",
    "echo agent-stack resume r-1 --allow-test a",
    "agent-stack run --resume",
  ])("passes %s", (c) => {
    const r = cmd(c);
    expect(r.code, r.stderr).toBe(0);
  });
});
