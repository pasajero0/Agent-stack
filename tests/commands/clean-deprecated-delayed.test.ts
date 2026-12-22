/**
 * Brief 14, point 10: `agent-stack clean-deprecated` prints the delete commands that agents asked for and guard-bash refused
 * (`.claude/tmp/delete-later.txt`), after the marked files, and empties the list after `--yes` worked. Nothing is printed for
 * no file or an empty one, and a link is not followed. The commands in the list are text: nothing here runs them.
 */
import { execFileSync } from "../child-env.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanDeprecatedCommand } from "../../src/commands/clean-deprecated.js";

let dir: string;
let lines: string[];
const HEADER = "agents asked to delete (not run):";
const LIST = ".claude/tmp/delete-later.txt";

const sh = (...args: string[]): string => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
function put(path: string, content: string): void {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}
const run = (yes: boolean) => cleanDeprecatedCommand({ yes }, { projectDir: dir, out: (l) => lines.push(l) });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "clean-dep-late-"));
  lines = [];
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@example.com");
  sh("config", "user.name", "T");
  sh("config", "commit.gpgsign", "false");
  put("keep.txt", "keep\n");
  put("old.txt", "@deprecated delete: replaced by keep.txt\nbody\n");
  put(".gitignore", ".claude/\n");
  sh("add", "-A");
  sh("commit", "-q", "-m", "chore: init");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("clean-deprecated: the list of refused deletes", () => {
  it("prints the lines after the marked files and before the hint, control characters taken out", async () => {
    put(LIST, "2026-12-16T10:00:00Z\timplementer\trm a.txt\n2026-12-16T10:01:00Z\trole\t\u001b[31mgit rm b\u0007\n");
    expect(await run(false)).toBe(0);
    const at = lines.indexOf(HEADER);
    expect(at).toBeGreaterThan(lines.findIndex((l) => l.includes("old.txt")));
    expect(lines[at + 1]).toBe("2026-12-16T10:00:00Z implementer rm a.txt");
    expect(lines[at + 2]).toBe("2026-12-16T10:01:00Z role [31mgit rm b");
    expect(lines.findIndex((l) => l.startsWith("nothing removed"))).toBeGreaterThan(at + 2);
    // Nothing was run and the list stays when --yes was not given.
    expect(readFileSync(join(dir, LIST), "utf8")).toContain("rm a.txt");
  });

  it("prints the list also when no file is marked", async () => {
    put("old.txt", "plain\n");
    sh("add", "-A");
    sh("commit", "-q", "-m", "chore: unmarked");
    put(LIST, "t\trole\trm a.txt\n");
    expect(await run(false)).toBe(0);
    expect(lines).toEqual(["no file is marked for deletion", HEADER, "t role rm a.txt"]);
  });

  it("no list file and an empty one change the output by nothing", async () => {
    await run(false);
    const plain = [...lines];
    expect(plain.some((l) => l.includes("agents asked"))).toBe(false);
    lines = [];
    put(LIST, "");
    await run(false);
    expect(lines).toEqual(plain);
  });

  it("--yes empties the list after its work succeeded", async () => {
    put(LIST, "t\trole\trm a.txt\n");
    expect(await run(true)).toBe(0);
    expect(lines).toContain(HEADER);
    expect(existsSync(join(dir, "old.txt"))).toBe(false);
    expect(statSync(join(dir, LIST)).size).toBe(0);
  });

  it("--yes that is refused leaves the list as it was", async () => {
    put("dirty.txt", "x\n");
    put(LIST, "t\trole\trm a.txt\n");
    expect(await run(true)).toBe(1);
    expect(readFileSync(join(dir, LIST), "utf8")).toBe("t\trole\trm a.txt\n");
  });

  it("a list file that is a link is neither read nor emptied", async () => {
    const target = join(dir, ".claude/elsewhere.txt");
    mkdirSync(join(dir, ".claude/tmp"), { recursive: true });
    writeFileSync(target, "t\trole\trm a.txt\n");
    symlinkSync(target, join(dir, LIST));
    expect(await run(true)).toBe(0);
    expect(lines.some((l) => l.includes("agents asked"))).toBe(false);
    expect(readFileSync(target, "utf8")).toBe("t\trole\trm a.txt\n");
  });

  it("a .claude/tmp that is a link is neither read nor emptied", async () => {
    const target = mkdtempSync(join(tmpdir(), "clean-dep-target-"));
    writeFileSync(join(target, "delete-later.txt"), "t\trole\trm a.txt\n");
    mkdirSync(join(dir, ".claude"), { recursive: true });
    symlinkSync(target, join(dir, ".claude/tmp"));
    expect(await run(true)).toBe(0);
    expect(lines.some((l) => l.includes("agents asked"))).toBe(false);
    expect(readFileSync(join(target, "delete-later.txt"), "utf8")).toBe("t\trole\trm a.txt\n");
    rmSync(target, { recursive: true, force: true });
  });
});
