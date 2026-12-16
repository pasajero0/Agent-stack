/**
 * The tree of the work tree (`treeNow`) must see a change that keeps the size and the mtime of a file, when the file is not older
 * than the index ("racily clean" in git). A copy of the index has a new mtime, so git would trust its old stat data and miss
 * the change; the line sets the mtime of the copy to that of the real index.
 */
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { changedSince, treeNow } from "../../src/line/task-cycle/guards.js";
import { git } from "./cycle-fixtures.js";

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A whole second in the past, so that nothing here depends on the clock. */
const T = 1_700_000_000;

describe("treeNow: a change in the same second as the index is seen", () => {
  it("a file of the same size and the same mtime as in the index, not older than the index, is named", () => {
    const dir = mkdtempSync(join(tmpdir(), "agent-stack-racy-"));
    made.push(dir);
    git(dir, "init", "-q", "-b", "main");
    for (const [k, v] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"], ["core.trustctime", "false"], ["core.checkStat", "minimal"]]) {
      git(dir, "config", k!, v!);
    }
    writeFileSync(join(dir, "a.txt"), "aaaa\n");
    utimesSync(join(dir, "a.txt"), T, T);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "chore: a");
    const before = git(dir, "rev-parse", "HEAD^{tree}");
    // The same length, the same mtime, and an index that is not newer than the file.
    writeFileSync(join(dir, "a.txt"), "bbbb\n");
    utimesSync(join(dir, "a.txt"), T, T);
    utimesSync(join(dir, ".git/index"), T, T);
    expect(changedSince(dir, before)).toEqual(["a.txt"]);
    expect(treeNow(dir)).not.toBe(before);
  });
});
