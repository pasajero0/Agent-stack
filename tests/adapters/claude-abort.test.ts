import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { setTimeout as delay } from "node:timers/promises";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { callClaude } from "../../src/adapters/claude/claude.js";
import type { CallSpec, CallIo } from "../../src/adapters/claude/types.js";

// Q1: moved out of claude.test.ts into the slow group: it starts a child process and a grandchild.
const FAKE = fileURLToPath(new URL("../helpers/fake-claude.mjs", import.meta.url));
const SCHEMA = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] };

const impl = (): CallSpec => ({
  role: "implement",
  commands: { test: "", lint: "", verify: "" },
  model: "sonnet",
  maxTurns: 60,
  schema: SCHEMA,
  budgetUsd: null,
});

/** True while a process with this pid exists. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Waits up to `ms` for the pid to disappear. */
async function gone(pid: number, ms = 3_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!alive(pid)) return true;
    await delay(50);
  }
  return !alive(pid);
}

describe("callClaude abort with the fake claude", () => {
  let dir: string;
  let script: string;
  let log: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "agent-stack-claude-"));
    script = join(dir, "script.json");
    log = join(dir, "log.jsonl");
    chmodSync(FAKE, 0o755);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const io = (responses: unknown[], over: Partial<CallIo> = {}): CallIo => {
    writeFileSync(script, JSON.stringify(responses));
    return {
      cwd: dir,
      prompt: "# Role: review\nSECRET-PROMPT-TEXT",
      runId: "20261118-120000",
      callsDir: join(dir, "calls"),
      callNo: 1,
      timeoutMs: 10_000,
      env: { AGENT_STACK_CLAUDE: FAKE, FAKE_CLAUDE_SCRIPT: script, FAKE_CLAUDE_LOG: log },
      ...over,
    };
  };

  /** A response whose exec starts a long-lived grandchild and records its pid, then keeps the fake busy. */
  const withGrandchild = (pidFile: string) => ({ exec: `sleep 30 & echo $! > '${pidFile}'; wait` });
  async function grandchildPid(pidFile: string): Promise<number> {
    for (let i = 0; i < 100 && !existsSync(pidFile); i++) await delay(20);
    return Number(readFileSync(pidFile, "utf8").trim());
  }

  it("v04 AC-51: an abort signal kills the whole process group and is an aborted outcome", async () => {
    const pidFile = join(dir, "grandchild.pid");
    const ctl = new AbortController();
    const pending = callClaude(impl(), io([withGrandchild(pidFile)], { timeoutMs: 20_000, signal: ctl.signal }));
    const pid = await grandchildPid(pidFile);
    expect(alive(pid)).toBe(true);
    const started = Date.now();
    ctl.abort();
    const out = await pending;
    expect(out.kind).toBe("aborted");
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(await gone(pid)).toBe(true);
    expect(existsSync(join(dir, "calls", "1-implement.json"))).toBe(true);
  });
});
