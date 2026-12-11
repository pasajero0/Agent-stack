/** Defect 149: a file command over the allow-list limit is split; the parts run one after another. */
import { describe, expect, it, vi } from "vitest";
import type { CheckRun } from "../../src/run/blocks/check/checks.js";
import type { Ctx } from "../../src/run/adapters/run/context.js";

const seen = vi.hoisted(() => ({ cmds: [] as string[], red: new Set<string>() }));
vi.mock("../../src/run/core/config/allow-list.js", () => ({
  checkAllowed: () => ({ kind: "allowed" }),
  checkFailed: () => "",
  cleanCommand: (c: string) => c,
}));
vi.mock("../../src/run/blocks/check/checks.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/run/blocks/check/checks.js")>()),
  runCheck: vi.fn(async (cmd: string): Promise<CheckRun> => {
    seen.cmds.push(cmd);
    const red = [...seen.red].some((r) => cmd.includes(r));
    return { cmd, exit: red ? 1 : 0, skipped: false, tail: `tail of ${cmd}`, ...(red ? { failing: `FAIL ${cmd}` } : {}) };
  }),
}));

import { runCheckParts } from "../../src/run/blocks/check/driver-check.js";
import { relatedCommand } from "../../src/run/blocks/check/related-files.js";
import { splitFileCommand, testFileCommand } from "../../src/run/blocks/check/test-files.js";

const files = (n: number): string[] => Array.from({ length: n }, (_, i) => `tests/some/deeply/nested/folder/with/a/long/path/file-number-${i}.test.ts`);

describe("splitFileCommand", () => {
  it("F149 AC-1: 60 long paths give several commands, each under 3500 characters, every file once and in order", () => {
    const all = files(60);
    const cmds = splitFileCommand((fs) => testFileCommand("pnpm vitest run", fs), all);
    expect(cmds.length).toBeGreaterThan(1);
    for (const c of cmds) expect(c.length).toBeLessThanOrEqual(3500);
    const found = cmds.flatMap((c) => all.filter((f) => c.includes(f)));
    expect(found).toEqual(all);
    for (const f of all) expect(cmds.filter((c) => c.includes(f)).length).toBe(1);
  });

  it("F149 AC-2: the related command is split the same way, with its own text kept in each part", () => {
    const cmds = splitFileCommand((fs) => relatedCommand("pnpm vitest related {files} --run", fs), files(60));
    expect(cmds.length).toBeGreaterThan(1);
    for (const c of cmds) {
      expect(c.length).toBeLessThanOrEqual(3500);
      expect(c.startsWith("pnpm vitest related ")).toBe(true);
      expect(c.endsWith(" --run")).toBe(true);
    }
  });

  it("F149 AC-3: with few files there is one command, exactly as today", () => {
    const few = files(3);
    expect(splitFileCommand((fs) => testFileCommand("pnpm vitest run", fs), few)).toEqual([testFileCommand("pnpm vitest run", few)]);
  });

  it("F149 AC-4: no files or no command gives no command", () => {
    expect(splitFileCommand((fs) => testFileCommand("pnpm vitest run", fs), [])).toEqual([]);
    expect(splitFileCommand((fs) => testFileCommand(undefined, fs), files(2))).toEqual([]);
  });

  it("F149 AC-5: one file whose own command is over the limit is still one command", () => {
    const long = `${"a/".repeat(2500)}x.test.ts`;
    const cmds = splitFileCommand((fs) => testFileCommand("pnpm vitest run", fs), [long, "b.test.ts"]);
    expect(cmds.length).toBe(2);
    expect(cmds[0]).toContain(long);
    expect(cmds[0]?.length).toBeGreaterThan(3500);
  });
});

describe("runCheckParts", () => {
  const ctx = {
    projectDir: "/nonexistent-split-file-command",
    cfg: { checkTimeoutMin: 7, checkSilentMin: 3 },
    run: { id: "r-20261210-000000", stage: null, next: "x" },
    out: () => undefined,
    progress: { line: () => undefined, heartbeat: () => () => undefined },
  } as unknown as Ctx;

  it("F149 AC-6: a red middle part makes the check red and the parts after it still run", async () => {
    seen.cmds = [];
    seen.red = new Set(["part-b"]);
    const lines: string[] = [];
    const c = { ...ctx, out: (l: string) => lines.push(l) } as unknown as Ctx;
    const r = await runCheckParts(c, ["run part-a", "run part-b", "run part-c"], "commands.testFile", { onTimeout: "keep" });
    expect(seen.cmds.filter((x) => x.includes("run part-")).length).toBe(3);
    expect(r.exit).not.toBe(0);
    expect(r.failing).toContain("part-b");
    expect(lines.some((l) => l.includes("part 2 of 3"))).toBe(true);
  });

  it("F149 AC-7: every part green gives a green check", async () => {
    seen.cmds = [];
    seen.red = new Set();
    const r = await runCheckParts(ctx, ["run one-a", "run one-b"], "commands.testFile", { onTimeout: "keep" });
    expect(r.exit).toBe(0);
    expect(r.skipped).toBe(false);
  });
});
