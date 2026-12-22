/**
 * The memo of `.claude/bin/allowed` for the engine tests (defects 133 and 134): it replays a result only when the real
 * matcher would give the same one. The spawn here is a fake that counts, so no process starts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { write } from "../hooks/fixture.js";
import { memoAllowed, type SpawnSync } from "./allowed-memo.js";

const MATCHER = "#!/usr/bin/env bash\n# the real matcher\n";
const created: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const d of created.splice(0)) rmSync(d, { recursive: true, force: true });
});

function project(gates = "{}", script = MATCHER): string {
  const dir = mkdtempSync(join(tmpdir(), "agent-stack-memo-"));
  created.push(dir);
  write(dir, ".claude/bin/allowed", script);
  write(dir, ".claude/gates.json", gates);
  chmodSync(join(dir, ".claude/bin/allowed"), 0o755);
  return dir;
}

/** A memo over a counting fake; every result has `status`, and its stdout names the call number. */
function counted(status: number | null = 0, error?: Error) {
  let n = 0;
  const real: SpawnSync = () => {
    n++;
    return { pid: 1, output: [], stdout: `call ${n}`, stderr: "", status, signal: null, ...(error ? { error } : {}) };
  };
  const spawn = memoAllowed(real, MATCHER);
  const ask = (dir: string, arg = "true"): string => String(spawn(join(dir, ".claude/bin/allowed"), [arg], { cwd: dir }).stdout);
  return { spawn, ask, calls: () => n };
}

describe("the allowed memo of the engine tests", () => {
  it("replays an allowed and a refused result for the same list and command, across projects", () => {
    for (const status of [0, 1]) {
      const m = counted(status);
      expect(m.ask(project())).toBe("call 1");
      expect(m.ask(project())).toBe("call 1");
      expect(m.calls()).toBe(1);
    }
  });

  it("runs the script again for another command, another gates.json or another PATH", () => {
    const m = counted();
    const dir = project();
    m.ask(dir);
    m.ask(dir, "false");
    write(dir, ".claude/gates.json", '{"run":{"allowedCommands":[]}}');
    m.ask(dir);
    vi.stubEnv("PATH", "/nowhere");
    m.ask(dir);
    expect(m.calls()).toBe(4);
  });

  it("always runs a script that is not the real matcher, or is not executable", () => {
    const m = counted();
    const stub = project("{}", "#!/bin/sh\nexit 0\n");
    m.ask(stub);
    m.ask(stub);
    const dir = project();
    m.ask(dir);
    chmodSync(join(dir, ".claude/bin/allowed"), 0o644);
    m.ask(dir);
    expect(m.calls()).toBe(4);
  });

  it("does not keep a failed check: exit 2, a signal or a spawn error", () => {
    for (const m of [counted(2), counted(null), counted(0, new Error("ETIMEDOUT"))]) {
      const dir = project();
      m.ask(dir);
      m.ask(dir);
      expect(m.calls()).toBe(2);
    }
  });

  it("passes every other command to the real spawn", () => {
    const m = counted();
    const dir = project();
    for (let i = 0; i < 2; i++) {
      m.spawn("git", ["status"], { cwd: dir });
      m.spawn(join(dir, ".claude/bin/allowed"), ["true"], { cwd: tmpdir() });
      m.spawn(join(dir, ".claude/bin/allowed"), ["true"], { cwd: dir, env: {} });
    }
    expect(m.calls()).toBe(6);
  });
});
