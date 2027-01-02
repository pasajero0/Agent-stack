/** wall1 AC-1, AC-2: role calls and check commands start inside the wall when `run.wall` is set, and as before when it is not. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startCommand } from "../../src/commands/start.js";
import { fakeWall } from "../helpers/wall1-fake.js";
import { GATES, git, put, quiet } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, doneWith, fake, roleRepo } from "./role-fixtures.js";

const aside: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  cleanProjects();
  cleanFakes();
  for (const d of aside.splice(0)) rmSync(d, { recursive: true, force: true });
});

const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "wall1-calls-"));
  aside.push(d);
  return d;
};

const STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test"] }, { step: "commit" }];

/** A project with one role call, one check command and a commit; `wall` is the `run.wall` value, absent when undefined. */
function project(test: string, wall: string | undefined): string {
  const dir = roleRepo({ workflows: { task: { attempts: 1, steps: STEPS } } });
  put(dir, "sec.sh", 'test "$WALL1_SECRET_TOKEN" = yes\n');
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: add sec.sh");
  const run = GATES["run"] as Json;
  const gates = {
    ...GATES,
    commands: { ...(GATES["commands"] as Json), test },
    run: { ...run, allowedCommands: [...(run["allowedCommands"] as string[]), "sh sec.sh"], ...(wall === undefined ? {} : { wall }) },
  };
  put(dir, ".claude/gates.json", JSON.stringify(gates));
  return dir;
}

/** The fake wall tool `srt`, a home with a token file, the wall temp root, and the seam that finds them. */
function seam(): { toolDir: string; tmpRoot: string; wallSeam: Json } {
  const toolDir = temp();
  fakeWall(toolDir, "holds");
  const home = temp();
  mkdirSync(join(home, ".config", "agent-stack"), { recursive: true });
  writeFileSync(join(home, ".config", "agent-stack", "claude-token"), "tok\n");
  const tmpRoot = realpathSync(temp());
  const path = `${toolDir}:${dirname(process.execPath)}:/usr/bin:/bin`;
  return { toolDir, tmpRoot, wallSeam: { home, platform: "linux", tmpRoot, env: { PATH: path, GH_TOKEN: "x" } } };
}

async function started(dir: string, wallSeam: Json): Promise<{ code: number; called: string[][] }> {
  const f = fake([doneWith()]);
  const code = await startCommand("task", "x", {}, { projectDir: dir, out: () => undefined, env: f.env, machine: quiet(), wall: wallSeam });
  return { code, called: f.log().map((l) => l.argv) };
}

const wallLines = (toolDir: string): string[] => {
  const log = join(toolDir, "wall.log");
  return existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((l) => l !== "" && !l.includes(" -e ")) : [];
};

describe("wall1 AC-1: the wall is off", () => {
  it("wall1 AC-1: no wall tool is called, the role starts as before and the check keeps its environment", async () => {
    const s = seam();
    vi.stubEnv("WALL1_SECRET_TOKEN", "yes");
    const dir = project("sh sec.sh", undefined);
    const r = await started(dir, s.wallSeam);
    expect(existsSync(join(s.toolDir, "wall.log"))).toBe(false);
    expect(r.called).toHaveLength(1);
    expect(r.called[0]?.[0]).toBe("-p");
    // The check saw the secret name, so it passed and the commit was made.
    expect(r.code).toBe(0);
    expect(git(dir, "log", "-1", "--format=%s")).toContain("add the work");
  });
});

describe("wall1 AC-2: the wall is on", () => {
  it("wall1 AC-2: the role call and the check start through the tool, with the cleaned environment; git and the commit do not", async () => {
    const s = seam();
    const dir = project("sh good.sh", "srt");
    const r = await started(dir, s.wallSeam);
    expect(r.code).toBe(0);
    expect(git(dir, "log", "-1", "--format=%s")).toContain("add the work");
    const [role, check, ...rest] = wallLines(s.toolDir);
    expect(rest).toEqual([]);
    const cwd = `cwd=${realpathSync(dir)} ;`;
    expect(role).toMatch(/^cwd=.* ; argv=--settings \S+-role\.json -- \S+ -p /);
    expect(role).toContain(cwd);
    expect(role).toContain('"sandbox":{"enabled":false}');
    expect(check).toMatch(/^cwd=.* ; argv=--settings \S+-check\.json -- bash -c sh good\.sh ; /);
    expect(check).toContain(cwd);
    // Two lines only (`rest` is empty): no call of `git` or of the commit went through the tool.
    expect(`${role}\n${check}`).not.toMatch(/ -- git /);
    for (const line of [role, check]) {
      expect(line).toContain("GH_TOKEN=unset");
      expect(line).toMatch(new RegExp(`TMPDIR=${s.tmpRoot}/agent-stack-wall-tmp-\\w+$`));
    }
  });
});
