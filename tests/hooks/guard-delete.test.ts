/**
 * Brief 14, point 1: a subagent (agent_id in the hook input) or a role of the driver or the runner (AGENT_STACK_RUN) does
 * not delete. guard-bash refuses each delete command and writes it to .claude/tmp/delete-later.txt. The chat is not
 * touched. The commands below are only text given to the hook as JSON: nothing here runs them.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "../child-env.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bash, cleanupProjects, deployHarness, runHook } from "./fixture.js";

let dir: string;
beforeAll(() => {
  dir = deployHarness();
});
afterAll(cleanupProjects);

const LIST = ".claude/tmp/delete-later.txt";
const listOf = (project: string): string[] => {
  const file = join(project, LIST);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l !== "") : [];
};

const AS = {
  subagent: (cmd: string, project = dir) =>
    runHook(project, "guard-bash.sh", { ...bash(cmd), agent_id: "a1b2c3", agent_type: "implementer" }, { AGENT_STACK_RUN: "" }),
  role: (cmd: string, project = dir) => runHook(project, "guard-bash.sh", bash(cmd), { AGENT_STACK_RUN: "r-20261216-101010" }),
  chat: (cmd: string, project = dir) => runHook(project, "guard-bash.sh", bash(cmd), { AGENT_STACK_RUN: "" }),
};

const DELETES = [
  "rm a.txt",
  "rm -rf build",
  "rm -f -- a.txt b.txt",
  "rmdir old",
  "unlink a.txt",
  "git rm a.txt",
  "git rm -r --cached src",
  "git clean -fd",
  "git clean -fdx",
  "find . -name '*.tmp' -delete",
  "find . -name '*.tmp' -exec rm {} \\;",
  "pnpm test && rm a.txt",
  "pnpm test; rm a.txt",
  "echo x | rm a.txt",
  "sudo rm a.txt",
  "command rm a.txt",
  "/bin/rm a.txt",
  "/usr/bin/unlink a.txt",
  "FOO=1 rm a.txt",
  "git status\nrm a.txt",
  "(rm a.txt)",
  "bash -c 'rm a.txt'",
  "git -C sub rm a.txt",
  // Through xargs.
  "find . -name x | xargs rm",
  "ls | xargs -0 -n1 rm -f",
  "xargs git rm",
  "ls | xargs -I {} rm {}",
  // After a shell keyword, a block, a wrapper word.
  "for f in *.bak; do rm $f; done",
  "if true; then rm a; fi",
  "if false; then echo; else rm a; fi",
  "{ rm a; }",
  "! rm a",
  "time rm a",
  "env FOO=1 rm a",
  "nohup rm a &",
  // The name in quotes or escaped, and a text that is run.
  '"rm" a.txt',
  "\\rm a.txt",
  'bash -lc "rm a"',
  'eval "rm a"',
  // More usual forms.
  "xargs -P 4 rm",
  "xargs -I f rm f",
  "timeout 9 rm a",
  "nice rm a",
  "env -u X rm a",
  "sudo -n rm a",
  "if false; then echo; elif rm a; then echo; fi",
  "eval rm a",
  "find . -exec sh -c 'rm \"$1\"' _ {} \\;",
  'echo "$(rm -rf b)"',
  // A shell text on a later line, and after sudo.
  "echo a\nbash -c 'rm a'",
  "sudo bash -c 'rm a'",
];

const PASSES = [
  'git commit -m "rm the file"',
  'grep "rm -rf" docs',
  "grep 'git rm' docs/a.md",
  "docker run --rm x",
  "git clean -n",
  "git clean -nd",
  "git clean --dry-run",
  "pnpm run rm-old",
  "echo rmdir",
  "git rmx a",
  "ls -la",
  "git status",
  "find . -name '*.ts'",
  "cat rm.txt",
  'git commit -m "do rm later"',
  'echo "then rm a"',
  'grep -rn "xargs rm" docs',
  'pnpm vitest run -t "rm"',
  "ls | xargs echo",
  "find . | xargs grep rmx",
  'echo "$(date)"',
  "xargs -P 4 echo",
  "timeout 9 pnpm test",
];

describe("guard-bash: a subagent does not delete", () => {
  it.each(DELETES)("refuses %j", (cmd) => {
    const r = AS.subagent(cmd);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("Blocked: an agent does not delete; the deletion comes at the end, in one step by a human.");
    expect(r.stderr).toContain(
      'A file in the project, a temporary one too: put "@deprecated delete: <reason>" on its first line (the second after "#!"); if it cannot hold a comment, name it in your report. A file outside the project: leave it. Then go on with the work.',
    );
  });

  it.each(PASSES)("passes %j", (cmd) => {
    expect(AS.subagent(cmd).code).toBe(0);
  });
});

describe("guard-bash: a role of the driver or the runner does not delete", () => {
  it.each(DELETES)("refuses %j", (cmd) => {
    const r = AS.role(cmd);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("an agent does not delete");
  });

  it.each(PASSES)("passes %j", (cmd) => {
    expect(AS.role(cmd).code).toBe(0);
  });
});

describe("guard-bash: the chat itself is not touched", () => {
  it.each(DELETES)("passes %j", (cmd) => {
    const r = AS.chat(cmd);
    expect(r.stderr).not.toContain("does not delete");
    expect(r.code).toBe(0);
  });

  it("an empty agent_id is the chat", () => {
    const r = runHook(dir, "guard-bash.sh", { ...bash("rm a.txt"), agent_id: "" }, { AGENT_STACK_RUN: "" });
    expect(r.code).toBe(0);
  });
});

describe("guard-bash: the list of refused deletes", () => {
  it("one line for each refusal: time, who, the command", () => {
    const project = deployHarness();
    AS.subagent("rm a.txt", project);
    AS.role("git rm b.txt", project);
    const lines = listOf(project);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\d{4}-\d{2}-\d{2}T\S+\timplementer\trm a\.txt$/);
    expect(lines[1]).toMatch(/\trole\tgit rm b\.txt$/);
  });

  it("the same command twice gives one line", () => {
    const project = deployHarness();
    AS.subagent("rm a.txt", project);
    AS.subagent("rm a.txt", project);
    AS.role("rm a.txt", project);
    expect(listOf(project)).toHaveLength(1);
  });

  it("a newline in the command becomes a space, and the line holds at most 300 characters of the command", () => {
    const project = deployHarness();
    AS.subagent(`echo one\nrm ${"x".repeat(400)}`, project);
    const [line] = listOf(project);
    const cmd = (line ?? "").split("\t")[2] ?? "";
    expect(cmd.startsWith("echo one rm xxx")).toBe(true);
    expect(cmd.length).toBeLessThanOrEqual(300);
  });

  it("a passing command and the chat add no line", () => {
    const project = deployHarness();
    AS.subagent("git status", project);
    AS.chat("rm a.txt", project);
    expect(listOf(project)).toEqual([]);
  });

  it("a folder that cannot be written does not change the refusal", () => {
    const project = deployHarness();
    mkdirSync(join(project, ".claude/tmp"), { recursive: true });
    chmodSync(join(project, ".claude/tmp"), 0o500);
    try {
      const r = AS.subagent("rm a.txt", project);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain("an agent does not delete");
    } finally {
      chmodSync(join(project, ".claude/tmp"), 0o700);
    }
  });

  it("a list file that is a link is not written: the refusal happens, the target stays as it was", () => {
    const project = deployHarness();
    const target = join(project, "elsewhere.txt");
    writeFileSync(target, "mine\n");
    mkdirSync(join(project, ".claude/tmp"), { recursive: true });
    symlinkSync(target, join(project, LIST));
    const r = AS.subagent("rm a.txt", project);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("an agent does not delete");
    expect(readFileSync(target, "utf8")).toBe("mine\n");
  });

  it("a list file that is a fifo is not written and does not hang the hook", () => {
    const project = deployHarness();
    mkdirSync(join(project, ".claude/tmp"), { recursive: true });
    execFileSync("mkfifo", [join(project, LIST)]);
    const r = AS.subagent("rm a.txt", project);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("an agent does not delete");
  });

  it("a .claude/tmp that is a link is not written: the refusal happens, the target stays empty", () => {
    const project = deployHarness();
    const target = mkdtempSync(join(tmpdir(), "delete-later-target-"));
    symlinkSync(target, join(project, ".claude/tmp"));
    const r = AS.subagent("rm a.txt", project);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("an agent does not delete");
    expect(readdirSync(target)).toEqual([]);
    rmSync(target, { recursive: true, force: true });
  });

  it("the list is a file, not a folder, in a project whose .claude/tmp does not exist yet", () => {
    const project = deployHarness();
    expect(existsSync(join(project, ".claude/tmp"))).toBe(false);
    AS.subagent("rm a.txt", project);
    expect(listOf(project)).toHaveLength(1);
  });
});
