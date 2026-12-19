/** story1 AC-8: a diff from a review base is cut at a file border when it is over 400 000 characters. */
import { afterEach, describe, expect, it } from "vitest";
import { headSha } from "../../src/run/adapters/git/git.js";
import { taskDiff } from "../../src/roles/diff.js";
import { spawnSync } from "../child-env.js";
import { git, put } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";
import { roleRepo } from "../runner/role-fixtures.js";

afterEach(cleanProjects);

const LIMIT = 400_000;

/** A text of about `size` characters in lines of 100, with a last line that names the file: a file that is whole ends with it. */
const big = (name: string, size: number): string => `${"x".repeat(99)}\n`.repeat(Math.floor(size / 100)) + `END-OF-${name}\n`;

function committed(files: Record<string, string>): { dir: string; base: string } {
  const dir = roleRepo();
  const base = headSha(dir);
  for (const [name, text] of Object.entries(files)) put(dir, name, text);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "feat: files");
  return { dir, base };
}

describe("story1 AC-8: the limit of a diff from a review base", () => {
  it("story1 AC-8: a diff over the limit is cut between files: the files that fit are whole, the others are named and left out", () => {
    const { dir, base } = committed({ "a.txt": big("a", 150_000), "b.txt": big("b", 150_000), "c.txt": big("c", 150_000) });
    const diff = taskDiff(dir, base, true);
    expect(diff.length).toBeLessThanOrEqual(LIMIT + 1_000);
    expect(diff).toContain("END-OF-a");
    expect(diff).toContain("END-OF-b");
    expect(diff).not.toContain("END-OF-c");
    expect(diff).not.toContain("diff --git a/c.txt");
    const note = diff.split("\n").filter((l) => l.includes("c.txt") && l.startsWith("("));
    expect(note).toHaveLength(1);
    expect(note[0]).toMatch(/open .*yourself|read .*yourself/);
  });

  it("story1 AC-8: one file that alone is over the limit is left out and named, the small files stay", () => {
    const { dir, base } = committed({ "huge.txt": big("huge", 450_000), "small.txt": big("small", 1_000) });
    const diff = taskDiff(dir, base, true);
    expect(diff).toContain("END-OF-small");
    expect(diff).not.toContain("END-OF-huge");
    expect(diff).toContain("huge.txt");
    expect(diff.split("\n").filter((l) => l.startsWith("(") && l.includes("huge.txt"))).toHaveLength(1);
    expect(diff.split("\n").filter((l) => l.startsWith("(") && l.includes("small.txt"))).toHaveLength(0);
  });

  it("story1 AC-8: each left-out file is named once, in the order of the diff", () => {
    const { dir, base } = committed({ "a.txt": big("a", 300_000), "b.txt": big("b", 300_000), "c.txt": big("c", 300_000) });
    const note = taskDiff(dir, base, true).split("\n").find((l) => l.startsWith("("))!;
    expect(note.indexOf("b.txt")).toBeGreaterThan(-1);
    expect(note.indexOf("c.txt")).toBeGreaterThan(note.indexOf("b.txt"));
    expect(note).not.toContain("a.txt");
  });

  it("story1 AC-8: a diff of exactly 400 000 characters is whole, and one more character cuts it", () => {
    const one = (n: number): { dir: string; base: string } => committed({ "one.txt": "y".repeat(n) });
    const probe = one(1_000);
    const room = LIMIT - taskDiff(probe.dir, probe.base).length;
    const exact = one(1_000 + room);
    const whole = taskDiff(exact.dir, exact.base, true);
    expect(whole.length).toBe(LIMIT);
    expect(whole).toBe(taskDiff(exact.dir, exact.base));
    const over = one(1_000 + room + 1);
    const cut = taskDiff(over.dir, over.base, true);
    expect(cut).not.toContain("yyyyyyyyyy");
    expect(cut).toContain("one.txt");
  });

  it("story1 AC-8: a diff of a usual run has no limit", () => {
    const { dir, base } = committed({ "a.txt": big("a", 300_000), "b.txt": big("b", 300_000) });
    const diff = taskDiff(dir, base);
    expect(diff.length).toBeGreaterThan(LIMIT);
    expect(diff).toContain("END-OF-a");
    expect(diff).toContain("END-OF-b");
    expect(diff).not.toMatch(/left out/);
  });

  it("story1 AC-8: new files that are not committed are cut at a file border too, and a file name with a space is named whole", () => {
    const dir = roleRepo();
    const base = headSha(dir);
    for (let i = 0; i < 30; i++) put(dir, `n${String(i).padStart(2, "0")}.txt`, big(`n${i}`, 19_000));
    put(dir, "with space.txt", big("space", 19_000));
    const diff = taskDiff(dir, base, true);
    expect(diff.length).toBeLessThan(LIMIT + 2_000);
    const left = diff.split("\n").find((l) => l.startsWith("(") && l.includes("left out"))!;
    expect(left).toContain("with space.txt");
    expect(diff).not.toContain("END-OF-space");
    expect(diff).toContain("END-OF-n0\n");
  });

  it("story1 AC-8: the diff of a usual run is what git wrote, then each new file after an empty line", () => {
    const { dir, base } = committed({ "a.txt": "one\n", "b.txt": "two\n" });
    put(dir, "c.txt", "three\n");
    const raw = spawnSync("git", ["diff", "--no-renames", base, "--", ".", ":(exclude).claude/tmp"], { cwd: dir, encoding: "utf8" }).stdout.trimEnd();
    expect(taskDiff(dir, base)).toBe(`${raw}\n\n--- new file c.txt\nthree\n`);
    expect(taskDiff(dir, base, true)).toBe(taskDiff(dir, base));
  });

  it("story1 AC-8: a left-out file with a non-ASCII name or a quote in its name is named as it is on the disk", () => {
    const { dir, base } = committed({ "é.md": big("e", 450_000), 'a"b.md': big("q", 450_000), "small.txt": big("small", 1_000) });
    const note = taskDiff(dir, base, true).split("\n").find((l) => l.startsWith("(") && l.includes("left out"))!;
    expect(note).toContain("é.md");
    expect(note).toContain('a"b.md');
    expect(note).not.toMatch(/\\\d{3}/);
  });

  it("story1 AC-8: the note names at most 100 files, then says how many more", () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 300; i++) files[`f${String(i).padStart(3, "0")}.txt`] = big(`f${i}`, 3_000);
    const { dir, base } = committed(files);
    const diff = taskDiff(dir, base, true);
    const kept = (diff.match(/^diff --git /gm) ?? []).length;
    const note = diff.split("\n").find((l) => l.startsWith("(") && l.includes("left out"))!;
    expect(kept).toBeGreaterThan(50);
    expect((note.match(/f\d{3}\.txt/g) ?? []).length).toBe(100);
    expect(note).toContain(`and ${300 - kept - 100} more`);
    expect(diff.length).toBeLessThanOrEqual(LIMIT + 2_000);
  });

  it("story1 AC-8: with 100 files or fewer left out no 'more' is said", () => {
    const { dir, base } = committed({ "a.txt": big("a", 300_000), "b.txt": big("b", 300_000) });
    expect(taskDiff(dir, base, true)).not.toContain(" more");
  });
});
