/** wall1 AC-7, AC-10: a run with the wall on refuses when the wall cannot open; a resume leaves the run as it was. */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { WallIo } from "../../src/adapters/process/wall.js";
import { startCommand } from "../../src/commands/start.js";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import { quiet, put } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, fake, roleRepo } from "./role-fixtures.js";
import { folderBytes, journalOf, RID, resume, stateFileOf } from "./resume-fixtures.js";
import { GATES } from "./cycle-fixtures.js";

const aside: string[] = [];
afterEach(() => {
  cleanProjects();
  cleanFakes();
  for (const d of aside.splice(0)) rmSync(d, { recursive: true, force: true });
});

const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "wall1-refuse-"));
  aside.push(d);
  return d;
};

/** A folder with the fake wall tool `srt` (`exit 0`). */
function toolFolder(): string {
  const d = temp();
  writeFileSync(join(d, "srt"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(d, "srt"), 0o755);
  return d;
}

/** A home with the token file, or with none. */
function homeFolder(token: boolean): string {
  const d = temp();
  if (token) {
    mkdirSync(join(d, ".config", "agent-stack"), { recursive: true });
    writeFileSync(join(d, ".config", "agent-stack", "claude-token"), "tok\n");
  }
  return d;
}

/** The seam of a wall that can open: the tool is found and a login is there. */
const goodSeam = (): Partial<WallIo> => ({ home: homeFolder(true), platform: "linux", tmpRoot: temp(), env: { PATH: toolFolder() } });

const gatesWith = (wall: unknown): Json => ({ ...GATES, run: { ...(GATES["run"] as Json), wall } });

const runsOf = (dir: string): string[] => {
  const folder = join(dir, ".claude/tmp/workflow-runs");
  return existsSync(folder) ? readdirSync(folder) : [];
};

/** A `start` with the wall seam; the fake `claude` logs each call. */
async function started(wall: unknown, seam: Partial<WallIo>): Promise<{ dir: string; code: number; text: string; called: number }> {
  const dir = roleRepo();
  put(dir, ".claude/gates.json", JSON.stringify(gatesWith(wall)));
  const f = fake([]);
  const lines: string[] = [];
  const code = await startCommand("task", "x", {}, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet(), wall: seam });
  return { dir, code, text: lines.join("\n"), called: f.log().length };
}

/** A run that stopped (its role is blocked), with the wall off; then `gates.json` gets `wall`. Gives the run folder as bytes. */
async function stopped(wall: unknown): Promise<string> {
  const dir = roleRepo();
  const answer = await runWorkflowLocked(
    { projectDir: dir, workflow: "task", task: { id: RID, text: "x", verify: "" }, journal: journalOf(dir), stateFile: stateFileOf(dir) },
    { ...quiet(), callRole: async () => ({ kind: "blocked", reason: "stop here" }) },
  );
  expect(answer.kind).toBe("stop");
  put(dir, ".claude/gates.json", JSON.stringify(gatesWith(wall)));
  return dir;
}

const NO_TOOL = 'wall: srt is not found. Install it in the project, or set run.wall to "" in .claude/gates.json.';
const NO_LOGIN = "wall: no login for the wall. Run claude setup-token and save the token to ~/.config/agent-stack/claude-token.";

describe("wall1 AC-7: the wall cannot open", () => {
  it("wall1 AC-7: the tool is not found: the line, exit 1, no run folder, no role call", async () => {
    const r = await started("srt", { ...goodSeam(), env: { PATH: temp() } });
    expect(r.code).toBe(1);
    expect(r.text).toContain(NO_TOOL);
    expect(runsOf(r.dir)).toEqual([]);
    expect(r.called).toBe(0);
  });

  it("wall1 AC-7: no token file and no CLAUDE_CODE_OAUTH_TOKEN: the line, exit 1, no run folder, no role call", async () => {
    const r = await started("srt", { ...goodSeam(), home: homeFolder(false) });
    expect(r.code).toBe(1);
    expect(r.text).toContain(NO_LOGIN);
    expect(runsOf(r.dir)).toEqual([]);
    expect(r.called).toBe(0);
  });

  it("wall1 AC-7: a resume of a stopped run with no tool: the line, exit 1, the run folder as before, no role call", async () => {
    const dir = await stopped("srt");
    const before = folderBytes(dir, `.claude/tmp/workflow-runs/${RID}`);
    const r = await resume(dir, {}, {}, { io: { wall: { ...goodSeam(), env: { PATH: temp() } } } });
    expect(r.code).toBe(1);
    expect(r.text).toContain(NO_TOOL);
    expect(r.calls).toEqual([]);
    expect(folderBytes(dir, `.claude/tmp/workflow-runs/${RID}`)).toEqual(before);
  });
});

describe("wall1 AC-10: a bad value or a platform that has no wall", () => {
  const BAD = 'gates.json run.wall must be "", a command name with no "/" or a path with "/", and hold no space; got "srt --debug". Fix .claude/gates.json.';

  it('wall1 AC-10: "srt --debug" with start: the line, exit 1, no run folder, no role call', async () => {
    const r = await started("srt --debug", goodSeam());
    expect(r.code).toBe(1);
    expect(r.text).toContain(BAD);
    expect(runsOf(r.dir)).toEqual([]);
    expect(r.called).toBe(0);
  });

  it("wall1 AC-10: platform win32 with start: the platform line, exit 1, no run folder, no role call", async () => {
    const r = await started("srt", { ...goodSeam(), platform: "win32" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("wall: srt works only on macOS and Linux; this platform is win32.");
    expect(runsOf(r.dir)).toEqual([]);
    expect(r.called).toBe(0);
  });

  it('wall1 AC-10: a resume with "srt --debug": the line, exit 1, the run folder as before, no role call', async () => {
    const dir = await stopped("srt --debug");
    const before = folderBytes(dir, `.claude/tmp/workflow-runs/${RID}`);
    const r = await resume(dir, {}, {}, { io: { wall: goodSeam() } });
    expect(r.code).toBe(1);
    expect(r.text).toContain(BAD);
    expect(r.calls).toEqual([]);
    expect(folderBytes(dir, `.claude/tmp/workflow-runs/${RID}`)).toEqual(before);
  });
});
