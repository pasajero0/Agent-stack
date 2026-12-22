/** The cases of tests/run/split-file-command.test.ts that pin src/checks/test-files.ts, and one case for changedFiles. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { relatedCommand } from "../../src/checks/related-files.js";
import { changedFiles, splitFileCommand } from "../../src/checks/test-files.js";
import { git, write } from "../hooks/fixture.js";

const files = (n: number): string[] => Array.from({ length: n }, (_, i) => `tests/some/deeply/nested/folder/with/a/long/path/file-number-${i}.test.ts`);

describe("splitFileCommand", () => {
  it("F149 AC-1: 60 long paths give several commands, each under 3500 characters, every file once and in order", () => {
    const all = files(60);
    const cmds = splitFileCommand((fs) => relatedCommand("pnpm vitest run {files}", fs), all);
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
    expect(splitFileCommand((fs) => relatedCommand("pnpm vitest run {files}", fs), few)).toEqual([relatedCommand("pnpm vitest run {files}", few)]);
  });

  it("F149 AC-4: no files or no command gives no command", () => {
    expect(splitFileCommand((fs) => relatedCommand("pnpm vitest run {files}", fs), [])).toEqual([]);
    expect(splitFileCommand((fs) => relatedCommand(undefined, fs), files(2))).toEqual([]);
  });

  it("F149 AC-5: one file whose own command is over the limit is still one command", () => {
    const long = `${"a/".repeat(2500)}x.test.ts`;
    const cmds = splitFileCommand((fs) => relatedCommand("pnpm vitest run {files}", fs), [long, "b.test.ts"]);
    expect(cmds.length).toBe(2);
    expect(cmds[0]).toContain(long);
    expect(cmds[0]?.length).toBeGreaterThan(3500);
  });
});

describe("changedFiles", () => {
  let dir = "";
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("driverout1 AC-5: the changed and new files since the base that still exist; none without a base", () => {
    dir = mkdtempSync(join(tmpdir(), "changed-files-"));
    git(dir, "init", "-q");
    write(dir, "kept.txt", "a");
    write(dir, "edited.txt", "a");
    write(dir, "gone.txt", "a");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "test: base");
    const base = git(dir, "rev-parse", "HEAD").trim();
    write(dir, "edited.txt", "b");
    write(dir, "new.txt", "a");
    rmSync(join(dir, "gone.txt"));
    expect(changedFiles(dir, base).sort()).toEqual(["edited.txt", "new.txt"]);
    expect(changedFiles(dir, null)).toEqual([]);
  });
});
