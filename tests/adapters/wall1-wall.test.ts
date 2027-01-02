import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkEnv, openWall, roleEnv } from "../../src/adapters/process/wall.js";
import type { Wall, WallIo } from "../../src/adapters/process/wall.js";

let root: string;
let project: string;
let home: string;
let tmpRoot: string;
let runsDir: string;

beforeEach(() => {
  // Not resolved on purpose: on macOS tmpdir() is under /var, a symlink to /private/var.
  root = mkdtempSync(join(tmpdir(), "wall1-"));
  project = join(root, "project");
  home = join(root, "home");
  tmpRoot = join(root, "tmp");
  runsDir = join(project, ".claude", "tmp", "workflow-runs");
  for (const d of [join(runsDir, "r-0"), join(runsDir, "r-1"), join(home, ".config", "agent-stack"), tmpRoot, join(project, "bin")]) {
    mkdirSync(d, { recursive: true });
  }
  writeFileSync(join(project, ".claude", "gates.json"), JSON.stringify({ sandbox: { allowedDomains: ["registry.npmjs.org"] } }));
  writeFileSync(join(home, ".config", "agent-stack", "claude-token"), "tok-login\n");
  writeFileSync(join(project, "bin", "srt"), "#!/bin/bash\nexit 0\n");
  chmodSync(join(project, "bin", "srt"), 0o755);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const ENV = {
  PATH: "/usr/bin:/bin",
  HOME: "/home/u",
  AGENT_STACK_OWNER: "owner",
  GIT_AUTHOR_NAME: "A",
  GH_TOKEN: "gh",
  ANTHROPIC_API_KEY: "key",
  SSH_AUTH_SOCK: "/sock",
  CLAUDE_CODE_OAUTH_TOKEN: "from-env",
};

function open(): Wall {
  const io: WallIo = { secretFolders: ["~/.ssh", "~/.config/gh"], home, platform: "linux", tmpRoot, env: ENV };
  const r = openWall({ projectDir: project, runId: "r-1", runsDir, setting: "bin/srt", io });
  if (!r.ok) throw new Error(r.line);
  return r.wall;
}

const json = (file: string): { filesystem: Record<string, string[]>; network: { allowedDomains: string[] } } =>
  JSON.parse(readFileSync(file, "utf8")) as { filesystem: Record<string, string[]>; network: { allowedDomains: string[] } };

describe("wall1 wall files and environments", () => {
  it("wall1 AC-3: the role wall file holds the keys of the Contract, and the other run folder but not the current one", () => {
    const wall = open();
    const f = json(wall.roleFile(project));
    const realProject = realpathSync(project);
    const realTmp = realpathSync(wall.tmp);
    const realConfig = realpathSync(wall.configDir);
    expect(f.filesystem.allowWrite).toEqual([realProject, realTmp, realConfig]);
    expect(f.filesystem.denyWrite).toEqual([".git", ".claude", ".agents", ".husky"].map((n) => join(realProject, n)));
    expect(f.filesystem.denyRead).toContain(realpathSync(join(runsDir, "r-0")));
    expect(f.filesystem.denyRead).not.toContain(realpathSync(join(runsDir, "r-1")));
    for (const p of [".ssh", ".config/gh", ".agent-stack", ".config/agent-stack", ".claude", ".claude.json"]) {
      expect(f.filesystem.denyRead).toContain(join(realpathSync(home), p));
    }
    expect(f.filesystem.denyRead).not.toContain(realConfig);
    expect(f.network.allowedDomains).toEqual(["api.anthropic.com"]);
    wall.close();
  });

  it("wall1 AC-3: the check wall file holds the keys of the Contract, with the own config folder unreadable", () => {
    const wall = open();
    const f = json(wall.checkFile(project));
    const realProject = realpathSync(project);
    expect(f.filesystem.allowWrite).toEqual([realProject, realpathSync(wall.tmp)]);
    expect(f.filesystem.denyWrite).toEqual([".git", ".claude", ".agents", ".husky"].map((n) => join(realProject, n)));
    expect(f.filesystem.denyRead).toContain(realpathSync(join(runsDir, "r-0")));
    expect(f.filesystem.denyRead).not.toContain(realpathSync(join(runsDir, "r-1")));
    expect(f.filesystem.denyRead).toContain(join(realpathSync(home), ".claude.json"));
    expect(f.filesystem.denyRead).toContain(realpathSync(wall.configDir));
    expect(f.network.allowedDomains).toEqual(["registry.npmjs.org"]);
    wall.close();
    expect(existsSync(wall.tmp)).toBe(false);
    expect(existsSync(wall.configDir)).toBe(false);
  });

  it("wall1 AC-4: a check gets no secret and no login, keeps the plain variables, and TMPDIR is the wall temp folder", () => {
    const wall = open();
    const env = checkEnv(wall, { NPM_TOKEN: "x", EXTRA: "y" });
    for (const k of ["GH_TOKEN", "ANTHROPIC_API_KEY", "SSH_AUTH_SOCK", "CLAUDE_CODE_OAUTH_TOKEN", "NPM_TOKEN"]) expect(env).not.toHaveProperty(k);
    expect(env).toMatchObject({ PATH: ENV.PATH, HOME: ENV.HOME, AGENT_STACK_OWNER: "owner", GIT_AUTHOR_NAME: "A", EXTRA: "y", TMPDIR: wall.tmp });
    wall.close();
  });

  it("wall1 AC-4: a role call gets the same, plus its config folder, its login and its temp folder", () => {
    const wall = open();
    const env = roleEnv(wall, { EXTRA: "y" });
    for (const k of ["GH_TOKEN", "ANTHROPIC_API_KEY", "SSH_AUTH_SOCK"]) expect(env).not.toHaveProperty(k);
    expect(env).toMatchObject({
      PATH: ENV.PATH,
      GIT_AUTHOR_NAME: "A",
      EXTRA: "y",
      TMPDIR: wall.tmp,
      CLAUDE_CONFIG_DIR: wall.configDir,
      CLAUDE_CODE_OAUTH_TOKEN: "from-env",
      CLAUDE_CODE_TMPDIR: wall.tmp,
    });
    wall.close();
  });
});
