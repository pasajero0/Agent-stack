/**
 * driverout1: the guards' copy of the allow list calls; the cases of tests/run/engine-allow-start.test.ts that pin
 * `checkAllowed` and `allowedList` (allow1 AC-4, AC-5).
 */
import { afterEach, describe, expect, it } from "vitest";
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, deployHarness, patchGates, write } from "../hooks/fixture.js";
import { allowedList, checkAllowed, cleanCommand } from "../../src/guards/allow-list.js";

afterEach(() => cleanupProjects());

const SCRIPT = ".claude/bin/allowed";

/** A deployed harness with `commands.test` "true" and these `run` settings in gates.json. */
function project(run?: Record<string, unknown>): string {
  const dir = deployHarness();
  patchGates(dir, { commands: { test: "true", lint: "" }, ...(run ? { run } : {}) });
  return dir;
}

/** Replaces .claude/bin/allowed with a stub shell script. */
function stub(dir: string, body: string, mode = 0o755): void {
  write(dir, SCRIPT, `#!/bin/sh\n${body}\n`);
  chmodSync(join(dir, SCRIPT), mode);
}

describe("allow1: a broken allow list check", () => {
  it("allow1 AC-5: a bad entry makes allowed exit 2; the check fails with its stderr line", () => {
    const dir = project({ allowedCommands: ["true", "eval"] });
    expect(checkAllowed(dir, "true")).toEqual({ kind: "failed", why: "allowed: run.allowedCommands entry 2 is bad: eval" });
    expect(allowedList(dir)).toEqual({ kind: "failed", why: "allowed: run.allowedCommands entry 2 is bad: eval" });
  });

  it("allow1 AC-5: a setting that is not an array of strings fails the check the same way", () => {
    const dir = project({ allowedCommands: "true" });
    expect(checkAllowed(dir, "true")).toEqual({ kind: "failed", why: "allowed: run.allowedCommands is not an array of strings" });
  });

  it("allow1 AC-5: an empty list refuses every command as not on the list", () => {
    const dir = project({ allowedCommands: [] });
    expect(checkAllowed(dir, "true")).toEqual({ kind: "refused", line: "refused: not on the list: true", why: "not on the list: true" });
    expect(allowedList(dir)).toEqual({ kind: "list", entries: [] });
  });

  it("allow1 AC-5: a stub that exits 2 gives its stderr line", () => {
    const dir = project();
    stub(dir, 'echo "allowed: the stub cannot read the list" >&2\nexit 2');
    expect(checkAllowed(dir, "true")).toEqual({ kind: "failed", why: "allowed: the stub cannot read the list" });
  });

  it("allow1 AC-5: a stub that exits with another code fails the check", () => {
    const dir = project();
    stub(dir, "exit 7");
    expect(checkAllowed(dir, "true")).toEqual({ kind: "failed", why: ".claude/bin/allowed exited 7" });
    expect(allowedList(dir)).toEqual({ kind: "failed", why: ".claude/bin/allowed exited 7" });
  });

  it("driverout1 AC-5: exit 1 with no refusal line is a failed check, not a refusal", () => {
    const dir = project();
    stub(dir, 'echo "something broke"\nexit 1');
    expect(checkAllowed(dir, "true")).toEqual({ kind: "failed", why: ".claude/bin/allowed exited 1" });
  });

  it("allow1 AC-5: a script that does not start fails the check", () => {
    const dir = project();
    stub(dir, "exit 0", 0o644);
    const check = checkAllowed(dir, "true");
    expect(check.kind).toBe("failed");
    expect(check.kind === "failed" ? check.why : "").toMatch(/^\.claude\/bin\/allowed did not start \(.+\)$/);
  });

  it("allow1 AC-5: a stub that runs over the limit fails the check (the wrapper, with a short limit)", () => {
    const dir = project();
    stub(dir, "exec sleep 5");
    const started = Date.now();
    expect(checkAllowed(dir, "true", 300)).toEqual({ kind: "failed", why: ".claude/bin/allowed ran over 0.3 s" });
    expect(Date.now() - started).toBeLessThan(4000);
  });
});

describe("allow1: an old gates.json without the setting", () => {
  it("allow1 AC-4: a gates.json without run.allowedCommands gives the default list", () => {
    const dir = project();
    expect(readFileSync(join(dir, ".claude/gates.json"), "utf8")).not.toContain("allowedCommands");
    expect(allowedList(dir)).toEqual({
      kind: "list",
      entries: ["true", "test", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health"],
    });
  });
});

describe("allow1: a command in a message", () => {
  it("driverout1 AC-5: a command is trimmed, each control character shows as ? and a long one is cut to 500 characters", () => {
    expect(cleanCommand("  pnpm test\nrm\u007f  ")).toBe("pnpm test?rm?");
    expect(cleanCommand("x".repeat(501))).toBe(`${"x".repeat(500)}…`);
    expect(cleanCommand("x".repeat(500))).toBe("x".repeat(500));
  });
});
