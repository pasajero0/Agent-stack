/** wall1 AC-6, AC-12: a check in a temp copy has its own wall file, and a wall file that cannot be written is a refusal or a red check. */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openWall, type Wall } from "../../src/adapters/process/wall.js";
import { realRun } from "../../src/checks/evidence-run.js";
import { runOnResult } from "../../src/checks/hidden-result.js";
import { KEPT_DIR, type Store } from "../../src/checks/hidden-store.js";
import { startCommand } from "../../src/commands/start.js";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import type { Run } from "../../src/runner/types.js";
import { fakeWall } from "../helpers/wall1-fake.js";
import { GATES, put, quiet } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";
import { cleanFakes, fake, roleRepo } from "../runner/role-fixtures.js";
import { folderBytes, journalOf, RID, resume, stateFileOf } from "../runner/resume-fixtures.js";

const aside: string[] = [];
const toClose: Wall[] = [];
afterEach(() => {
  for (const w of toClose.splice(0)) w.close();
  cleanProjects();
  cleanFakes();
  for (const d of aside.splice(0)) {
    try {
      chmodSync(d, 0o700);
    } catch {
      // already gone
    }
    rmSync(d, { recursive: true, force: true });
  }
});

const temp = (): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "wall1-copies-")));
  aside.push(d);
  return d;
};

interface World {
  toolDir: string;
  tmpRoot: string;
  project: string;
  seam: { home: string; platform: "linux"; tmpRoot: string; env: Record<string, string> };
}

/** A fake wall tool `srt` that holds, a home with a token file, a wall temp root and a project. */
function world(): World {
  const toolDir = temp();
  fakeWall(toolDir, "holds");
  const home = temp();
  mkdirSync(join(home, ".config", "agent-stack"), { recursive: true });
  writeFileSync(join(home, ".config", "agent-stack", "claude-token"), "tok\n");
  const tmpRoot = temp();
  const project = realpathSync(roleRepo());
  return { toolDir, tmpRoot, project, seam: { home, platform: "linux", tmpRoot, env: { PATH: `${toolDir}:/usr/bin:/bin` } } };
}

/** The open wall of the project of `w`, closed after the test. */
function opened(w: World): Wall {
  const r = openWall({ projectDir: w.project, runId: "r-1", runsDir: join(w.project, ".claude/tmp/workflow-runs"), setting: "srt", io: { secretFolders: [], ...w.seam } });
  if (!r.ok) throw new Error(r.line);
  toClose.push(r.wall);
  return r.wall;
}

/** The parts of a `Run` that `runIn` reads: the limits, the task id and the wall. */
function runOf(w: World, wall: Wall): Run {
  return { config: { checkTimeoutMin: 1, checkSilentMin: 0 }, job: { projectDir: w.project, task: { id: "t1", text: "x", verify: "" } }, wall } as unknown as Run;
}

/** A store with one kept file `h.sh` that exits 0. */
function storeOf(): Store {
  const dir = temp();
  mkdirSync(join(dir, KEPT_DIR), { recursive: true });
  writeFileSync(join(dir, KEPT_DIR, "h.sh"), "exit 0\n");
  return { dir, sha: "x", files: ["h.sh"], base: {}, notes: {} };
}

const hiddenInput = (run: Run, store: Store) => ({ run, store, settings: { command: "sh {file}", dir: "hidden" }, prepare: "", key: "k", plan: "p", files: ["h.sh"] });

const logLines = (toolDir: string): string[] => {
  const log = join(toolDir, "wall.log");
  return existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((l) => l !== "") : [];
};

/** The `allowWrite` of the wall file that the first tool call got, and the name of the copy folder that call ran in. The copy is gone by now, so no `realpath`. */
function firstCall(toolDir: string): { work: string; allowWrite: string[]; ranIn: string } {
  const line = logLines(toolDir)[0] ?? "";
  const cwd = /^cwd=(.*?) ; argv=/.exec(line)?.[1] ?? "";
  const file = JSON.parse(readFileSync(join(toolDir, "wall-1.json"), "utf8")) as { filesystem: { allowWrite: string[] } };
  return { work: file.filesystem.allowWrite[0] ?? "", allowWrite: file.filesystem.allowWrite, ranIn: basename(dirname(cwd)) };
}

describe("wall1 AC-6: a check in a temp copy has its own wall file", () => {
  it("wall1 AC-6: the hidden check gets the copy, not the project, in allowWrite", async () => {
    const w = world();
    const r = await runOnResult(hiddenInput(runOf(w, opened(w)), storeOf()));
    expect("ends" in r && r.ends["h.sh"]).toBe(0);
    const call = firstCall(w.toolDir);
    expect(basename(dirname(call.work))).toBe(call.ranIn);
    expect(call.ranIn).toMatch(/^agent-stack-hidden-/);
    expect(call.allowWrite).not.toContain(w.project);
  });

  it("wall1 AC-6: the evidence run gets the copy, not the project, in allowWrite", async () => {
    const w = world();
    const r = await realRun(runOf(w, opened(w)), "true", undefined, "");
    expect("show" in r && r.show?.exit).toBe(0);
    const call = firstCall(w.toolDir);
    expect(basename(dirname(call.work))).toBe(call.ranIn);
    expect(call.ranIn).toMatch(/^agent-stack-evidence-/);
    expect(call.allowWrite).not.toContain(w.project);
  });
});

const MISSING = /^wall: no wall file: (.+?): ENOENT/;

/** A `start` of the workflow `task` with the wall seam; the fake `claude` logs each call. */
async function started(w: World, tmpRoot: string): Promise<{ code: number; lines: string[]; called: number }> {
  put(w.project, ".claude/gates.json", JSON.stringify({ ...GATES, run: { ...(GATES["run"] as object), wall: "srt" } }));
  const f = fake([]);
  const lines: string[] = [];
  const code = await startCommand("task", "x", {}, { projectDir: w.project, out: (l) => lines.push(l), env: f.env, machine: quiet(), wall: { ...w.seam, tmpRoot } });
  return { code, lines, called: f.log().length };
}

describe("wall1 AC-12: a wall file that cannot be written", () => {
  it("wall1 AC-12: start with a missing tmpRoot prints the line, exits 1, makes no run folder and calls no role", async () => {
    const w = world();
    const gone = join(w.tmpRoot, "gone");
    const r = await started(w, gone);
    expect(r.code).toBe(1);
    expect(r.lines.join("\n")).toContain(`wall: no wall file: ${gone}: `);
    const runs = join(w.project, ".claude/tmp/workflow-runs");
    expect(existsSync(runs) ? readdirSync(runs) : []).toEqual([]);
    expect(r.called).toBe(0);
  });

  it("wall1 AC-12: openWall with a missing project folder names that folder", () => {
    const w = world();
    const gone = join(w.tmpRoot, "no-project");
    const r = openWall({ projectDir: gone, runId: "r-1", runsDir: join(gone, "runs"), setting: "srt", io: { secretFolders: [], ...w.seam } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(MISSING.exec(r.line)?.[1]).toBe(gone);
    expect(readdirSync(w.tmpRoot)).toEqual([]);
  });

  it("wall1 AC-12: a resume with a missing tmpRoot leaves the run folder as it was", async () => {
    const w = world();
    const dir = w.project;
    const answer = await runWorkflowLocked(
      { projectDir: dir, workflow: "task", task: { id: RID, text: "x", verify: "" }, journal: journalOf(dir), stateFile: stateFileOf(dir) },
      { ...quiet(), callRole: async () => ({ kind: "blocked", reason: "stop here" }) },
    );
    expect(answer.kind).toBe("stop");
    put(dir, ".claude/gates.json", JSON.stringify({ ...GATES, run: { ...(GATES["run"] as object), wall: "srt" } }));
    const folder = `.claude/tmp/workflow-runs/${RID}`;
    const before = folderBytes(dir, folder);
    const gone = join(w.tmpRoot, "gone");
    const r = await resume(dir, {}, {}, { io: { wall: { ...w.seam, tmpRoot: gone } } });
    expect(r.code).toBe(1);
    expect(r.text).toContain(`wall: no wall file: ${gone}: `);
    expect(r.calls).toEqual([]);
    expect(folderBytes(dir, folder)).toEqual(before);
  });

  it("wall1 AC-12: a copy whose wall file cannot be written gives a red check with the line", async () => {
    // For the root user `chmod` closes nothing: this case holds for a normal user only (not checked as root).
    if (process.getuid?.() === 0) return;
    const w = world();
    const wall = opened(w);
    const filesDir = readdirSync(w.tmpRoot).find((n) => n.startsWith("agent-stack-wall-") && !n.includes("-tmp-") && !n.includes("-config-"));
    expect(filesDir).toBeDefined();
    const closed = join(w.tmpRoot, filesDir ?? "");
    chmodSync(closed, 0o500);
    const store = storeOf();
    const r = await runOnResult(hiddenInput(runOf(w, wall), store));
    chmodSync(closed, 0o700);
    expect("ends" in r && r.ends["h.sh"]).toBe(1);
    const text = readFileSync(join(store.dir, "output", "t1", "h.sh.txt"), "utf8");
    expect(text).toMatch(/^wall: no wall file: \S+: /);
    expect(logLines(w.toolDir)).toEqual([]);
  });
});
