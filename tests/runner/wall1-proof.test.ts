/** wall1 AC-5, AC-8, AC-9, AC-11: the runner proves the wall before the first role call, and removes what it made. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openWall, type WallIo } from "../../src/adapters/process/wall.js";
import { startCommand } from "../../src/commands/start.js";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import { fakeWall, type WallKind } from "../helpers/wall1-fake.js";
import { GATES, git, put, quiet } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, fake, roleRepo } from "./role-fixtures.js";
import { journalOf, RID, resume, stateFileOf } from "./resume-fixtures.js";

const aside: string[] = [];
afterEach(() => {
  cleanProjects();
  cleanFakes();
  for (const d of aside.splice(0)) rmSync(d, { recursive: true, force: true });
});

const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "wall1-proof-"));
  aside.push(d);
  return d;
};

interface Setup {
  toolDir: string;
  home: string;
  tmpRoot: string;
  seam: Partial<WallIo>;
}

/** A fake wall tool of `kind` named `srt`, a home with a token file, and the seam that finds them. */
function setup(kind: WallKind, proofMs?: number): Setup {
  const toolDir = temp();
  fakeWall(toolDir, kind);
  const home = temp();
  mkdirSync(join(home, ".config", "agent-stack"), { recursive: true });
  writeFileSync(join(home, ".config", "agent-stack", "claude-token"), "tok\n");
  const tmpRoot = temp();
  const seam = { home, platform: "linux" as const, tmpRoot, env: { PATH: `${toolDir}:/usr/bin:/bin`, GH_TOKEN: "x" }, ...(proofMs === undefined ? {} : { proofMs }) };
  return { toolDir, home, tmpRoot, seam };
}

const gatesWithWall = (): Json => ({ ...GATES, run: { ...(GATES["run"] as Json), wall: "srt" } });

const proofCalls = (toolDir: string): string[] => {
  const log = join(toolDir, "wall.log");
  return existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((l) => l.includes(" -e ")) : [];
};

const proofFolders = (home: string): string[] => {
  const d = join(home, ".agent-stack");
  return existsSync(d) ? readdirSync(d).filter((n) => n.startsWith("wall-proof-")) : [];
};

/** A `start` with the wall seam; the fake `claude` logs each call. */
async function started(s: Setup): Promise<{ dir: string; code: number; lines: string[]; called: number }> {
  const dir = roleRepo();
  put(dir, ".claude/gates.json", JSON.stringify(gatesWithWall()));
  const f = fake([]);
  const lines: string[] = [];
  const code = await startCommand("task", "x", {}, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet(), wall: s.seam });
  return { dir, code, lines, called: f.log().length };
}

const PASSED = /^wall: on \(srt\), proof passed in \d+ ms$/;

describe("wall1 AC-5: the proof passes before the first role call", () => {
  it("wall1 AC-5: start prints the passed line before the first step line, with one proof call", async () => {
    const s = setup("holds");
    const r = await started(s);
    const at = r.lines.findIndex((l) => PASSED.test(l));
    expect(at).toBe(0);
    expect(r.lines.length).toBeGreaterThan(1);
    expect(proofCalls(s.toolDir)).toHaveLength(1);
  });

  it("wall1 AC-5: resume prints the passed line before the first step line, with one proof call", async () => {
    const s = setup("holds");
    const dir = roleRepo();
    const answer = await runWorkflowLocked(
      { projectDir: dir, workflow: "task", task: { id: RID, text: "x", verify: "" }, journal: journalOf(dir), stateFile: stateFileOf(dir) },
      { ...quiet(), callRole: async () => ({ kind: "blocked", reason: "stop here" }) },
    );
    expect(answer.kind).toBe("stop");
    put(dir, ".claude/gates.json", JSON.stringify(gatesWithWall()));
    const r = await resume(dir, {}, {}, { io: { wall: s.seam } });
    const at = r.lines.findIndex((l) => PASSED.test(l));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(r.lines.slice(0, at).join("\n")).not.toMatch(/implement|review|check|step/i);
    expect(r.lines.length).toBeGreaterThan(at + 1);
    expect(proofCalls(s.toolDir)).toHaveLength(1);
  });
});

describe("wall1 AC-8: a result is not as expected", () => {
  it("wall1 AC-8: a tool with no sandbox gives three lines, exit 1 and no role call", async () => {
    const s = setup("open");
    const r = await started(s);
    expect(r.code).toBe(1);
    const text = r.lines.join("\n");
    expect(text).toContain("wall: the proof failed: write outside the project was allowed, expected denied");
    expect(text).toContain("wall: the proof failed: read of the planted secret was allowed, expected denied");
    expect(text).toContain("wall: the proof failed: write into .claude was allowed, expected denied");
    expect(r.called).toBe(0);
  });
});

describe("wall1 AC-9: the proof does not run", () => {
  it("wall1 AC-9: a tool that exits 0 and runs nothing: the line, exit 1, no role call", async () => {
    const s = setup("empty");
    const r = await started(s);
    expect(r.code).toBe(1);
    expect(r.lines.join("\n")).toContain("wall: the proof did not run: the inside file is not written");
    expect(r.called).toBe(0);
  });

  it("wall1 AC-9: no answer in the limit: the line, exit 1, no role call", async () => {
    const s = setup("slow", 300);
    const r = await started(s);
    expect(r.code).toBe(1);
    expect(r.lines.join("\n")).toContain("wall: the proof did not run: no answer in");
    expect(r.called).toBe(0);
  });
});

/**
 * A run of a fresh project with the wall on, through the public runner: the proof runs before the first role call,
 * and the first role call stops the run. Gives the answer, the wall lines, the project and its `git status --porcelain` before.
 */
async function proved(kind: WallKind, proofMs?: number, signal?: AbortSignal) {
  const s = setup(kind, proofMs);
  const dir = roleRepo();
  put(dir, ".claude/gates.json", JSON.stringify(gatesWithWall()));
  const before = git(dir, "status", "--porcelain");
  const wallLines: string[] = [];
  const answer = await runWorkflowLocked(
    { projectDir: dir, workflow: "task", task: { id: RID, text: "x", verify: "" }, journal: journalOf(dir), stateFile: stateFileOf(dir), ...(signal === undefined ? {} : { signal }) },
    { ...quiet(), wall: { secretFolders: [], ...s.seam }, onWall: (l) => wallLines.push(l), callRole: async () => ({ kind: "blocked", reason: "stop here" }) },
  );
  return { s, dir, before, answer, wallLines };
}

const reasons = (r: Awaited<ReturnType<typeof proved>>): string[] => (r.answer.kind === "refused" ? r.answer.reasons : []);

describe("wall1 AC-11: nothing is left", () => {
  const clean = (r: { s: Setup; dir: string; before: string }): void => {
    expect(proofFolders(r.s.home)).toEqual([]);
    expect(readdirSync(join(r.dir, ".claude")).filter((n) => n.startsWith("wall-proof-"))).toEqual([]);
    expect(git(r.dir, "status", "--porcelain")).toBe(r.before);
  };

  it("wall1 AC-11: a passed proof leaves no planted folder and no inside file", async () => {
    const r = await proved("holds");
    expect(r.answer.kind).not.toBe("refused");
    expect(r.wallLines).toHaveLength(1);
    expect(r.wallLines[0]).toMatch(PASSED);
    clean(r);
  });

  it("wall1 AC-11: a failed proof leaves no planted folder, no inside file and no claude file", async () => {
    const r = await proved("open");
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r).join("\n")).toContain("wall: the proof failed:");
    expect(r.wallLines).toEqual([]);
    clean(r);
  });

  it("wall1 AC-11: a proof that did not run leaves nothing", async () => {
    const r = await proved("empty");
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r).join("\n")).toContain("wall: the proof did not run:");
    expect(r.wallLines).toEqual([]);
    clean(r);
  });

  it("wall1 AC-11: an interrupted proof leaves nothing", async () => {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 200);
    const r = await proved("slow", undefined, ctl.signal);
    expect(r.answer.kind).toBe("refused");
    expect(reasons(r)).toEqual(["wall: the proof did not run: interrupted"]);
    clean(r);
  });

  it("wall1 AC-11: after a run the wall temp folder and the wall files are gone", async () => {
    const s = setup("holds");
    await started(s);
    expect(readdirSync(s.tmpRoot)).toEqual([]);
  });

  it("wall1 AC-11: close() removes the wall files of a temp copy too", () => {
    const s = setup("holds");
    const dir = roleRepo();
    const copy = temp();
    const opened = openWall({ projectDir: dir, runId: "r-1", runsDir: join(dir, ".claude/tmp/workflow-runs"), setting: "srt", io: { secretFolders: [], ...s.seam } });
    if (!opened.ok) throw new Error(opened.line);
    expect(opened.wall.addFolder(copy)).toBeNull();
    const copyRoleFile = opened.wall.roleFile(copy);
    expect(existsSync(copyRoleFile)).toBe(true);
    expect(readdirSync(s.tmpRoot).length).toBeGreaterThan(0);
    opened.wall.close();
    expect(existsSync(copyRoleFile)).toBe(false);
    expect(readdirSync(s.tmpRoot)).toEqual([]);
  });
});
