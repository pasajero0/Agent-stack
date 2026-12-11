import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, platform, release } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { toolVersion } from "../../src/shared/tool-version.js";
import { runEnv } from "../../src/run/adapters/env/env.js";

const dir = mkdtempSync(join(tmpdir(), "env-test-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function fake(name: string, body: string): string {
  const p = join(dir, name);
  writeFileSync(p, `#!/bin/sh\n${body}\n`);
  chmodSync(p, 0o755);
  return p;
}

describe("runEnv", () => {
  it("checks1 AC-3: records platform, release, node, agentStack and the first line of claude --version", () => {
    const bin = fake("ok", 'echo "  1.2.3 (Claude Code)  "; echo second');
    const env = runEnv({ AGENT_STACK_CLAUDE: bin });
    expect(env.platform).toBe(platform());
    expect(env.release).toBe(release());
    expect(env.node).toBe(process.version);
    expect(env.agentStack).toBe(toolVersion());
    expect(env.claude).toBe("1.2.3 (Claude Code)");
  });

  it("checks1 AC-4: a non-zero exit gives claude: null", () => {
    const bin = fake("fail", "echo 1.0.0; exit 3");
    expect(runEnv({ AGENT_STACK_CLAUDE: bin }).claude).toBeNull();
  });

  it("checks1 AC-4: a timeout gives claude: null", () => {
    const bin = fake("slow", "sleep 5; echo 1.0.0");
    expect(runEnv({ AGENT_STACK_CLAUDE: bin }, 200).claude).toBeNull();
  });

  it("checks1 AC-4: a binary that is not found gives claude: null", () => {
    expect(runEnv({ AGENT_STACK_CLAUDE: join(dir, "missing") }).claude).toBeNull();
  });

  it("checks1 AC-4: empty output gives claude: null", () => {
    const bin = fake("empty", "exit 0");
    expect(runEnv({ AGENT_STACK_CLAUDE: bin }).claude).toBeNull();
  });
});
