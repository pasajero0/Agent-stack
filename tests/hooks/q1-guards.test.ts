import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bash, cleanupProjects, deployHarness, edit, readTool, runHook, writeTool } from "./fixture.js";

let dir: string;
let home: string;
beforeAll(() => {
  dir = deployHarness();
  home = mkdtempSync(join(tmpdir(), "q1-home-"));
});
afterAll(() => {
  cleanupProjects();
  rmSync(home, { recursive: true, force: true });
});

const decision = (stdout: string) => JSON.parse(stdout).hookSpecificOutput.permissionDecision;

describe("guard-file: CLAUDE.md", () => {
  it.each(["CLAUDE.md", "docs/CLAUDE.md", "./CLAUDE.md"])("Q1 AC-1: blocks Edit and Write of %s", (rel) => {
    for (const input of [edit(join(dir, rel)), writeTool(join(dir, rel))]) {
      const r = runHook(dir, "guard-file.sh", input);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain("only a human edits it");
    }
  });

  it("Q1 AC-1: passes a file that only has CLAUDE.md in its name", () => {
    expect(runHook(dir, "guard-file.sh", writeTool(join(dir, "docs/NOT-CLAUDE.md.txt"))).code).toBe(0);
  });

  it("Q1 AC-1: still lets Read open CLAUDE.md", () => {
    const r = runHook(dir, "guard-file.sh", readTool(join(dir, "CLAUDE.md")));
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
  });
});

describe("guard-file: Read of secret files in the home folder", () => {
  it.each([".ssh/config", ".ssh/id_work", ".aws/config", ".npmrc", ".netrc", ".config/gh/hosts.yml", ".docker/config.json"])(
    "Q1 AC-2: asks before Read of ~/%s",
    (rel) => {
      const r = runHook(dir, "guard-file.sh", readTool(join(home, rel)), { HOME: home });
      expect(r.code).toBe(0);
      expect(decision(r.stdout)).toBe("ask");
    }
  );

  it.each([".ssh/id_work.pub", ".ssh/known_hosts", ".config/other/x", ".bashrc"])(
    "Q1 AC-2: passes Read of ~/%s",
    (rel) => {
      const r = runHook(dir, "guard-file.sh", readTool(join(home, rel)), { HOME: home });
      expect(r.code).toBe(0);
      expect(r.stdout).toBe("");
    }
  );

  it.each([".SSH/id_work", ".NPMRC", ".Config/GH/hosts.yml", ".Docker/Config.json"])(
    "Q1 AC-2: asks before Read of ~/%s in another letter case",
    (rel) => {
      const r = runHook(dir, "guard-file.sh", readTool(join(home, rel)), { HOME: home });
      expect(r.code).toBe(0);
      expect(decision(r.stdout)).toBe("ask");
    }
  );

  it("Q1 AC-2: asks in guard-bash for ~/.SSH/id_work and $HOME/.NPMRC", () => {
    for (const cmd of ["cat ~/.SSH/id_work", "cat $HOME/.NPMRC"]) {
      const r = runHook(dir, "guard-bash.sh", bash(cmd), { HOME: home });
      expect(r.code).toBe(0);
      expect(decision(r.stdout)).toBe("ask");
    }
  });

  it("Q1 AC-2: a project .npmrc is not a home secret", () => {
    const r = runHook(dir, "guard-file.sh", readTool(join(dir, ".npmrc")), { HOME: home });
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
  });

  it("Q1 AC-2: asks in guard-bash for the same files, with ~ and $HOME", () => {
    for (const cmd of ["cat ~/.npmrc", "cat $HOME/.netrc", "grep x ~/.config/gh/hosts.yml", "cat ~/.docker/config.json"]) {
      const r = runHook(dir, "guard-bash.sh", bash(cmd), { HOME: home });
      expect(r.code).toBe(0);
      expect(decision(r.stdout)).toBe("ask");
    }
  });
});

describe("guard-bash: the driver as the bare command", () => {
  it.each([
    "agent-stack run task x | tee log",
    "agent-stack run task x && echo done",
    "cd repo && agent-stack run task x",
    "agent-stack run task x; echo done",
    "agent-stack run task x > log.txt",
    "agent-stack run task x 2>&1",
    "agent-stack run task x &",
    "node bin/cli.mjs run task x | cat",
    "./bin/cli.mjs run task x > out",
    "echo go | agent-stack run task x",
    "agent-stack run task x\necho done",
    "agent-stack run --resume r1 | cat",
  ])("Q1 AC-3: refuses %s", (cmd) => {
    const r = runHook(dir, "guard-bash.sh", bash(cmd));
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("bare command");
  });

  it.each([
    "agent-stack run task x",
    'agent-stack run task "fix a; b | c"',
    "agent-stack run task 'fix > x'",
    "node bin/cli.mjs run task x",
    "agent-stack run --status r1 | cat",
    "agent-stack run --status r1 --json | jq .",
    "agent-stack run --stats --json | jq .",
    "agent-stack run --watch r1 > log",
    "agent-stack run task 'a\nb'\n",
    "agent-stack status | cat",
    "echo agent-stack run | cat",
    'git commit -m "docs: agent-stack run && more"',
  ])("Q1 AC-3: passes %s", (cmd) => {
    const r = runHook(dir, "guard-bash.sh", bash(cmd));
    expect(r.code).toBe(0);
    expect(r.stderr).not.toContain("bare command");
  });
});

describe("guard-bash: the driver by a relative path", () => {
  // <P> is the project directory as the hook gets it, <R> is its physical path (macOS: /var → /private/var).
  const inProject = (cmd: string) => cmd.replaceAll("<P>", dir).replaceAll("<R>", realpathSync(dir));
  const refused = (r: { code: number; stderr: string }) => {
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("node bin/cli.mjs run");
    expect(r.stderr.trim().split("\n")).toHaveLength(1);
  };

  it.each([
    "node <P>/bin/cli.mjs run task x",
    "node <R>/bin/cli.mjs run task x",
    "node <P>/bin/cli.mjs run --resume r1",
    "node <P>/bin/cli.mjs run --resume r1 --status",
    "<P>/bin/cli.mjs run task x",
    "/usr/local/bin/node <P>/bin/cli.mjs run task x",
    "FOO=1 node <P>/bin/cli.mjs run task x",
    'node "<P>/bin/cli.mjs" run task x',
    "node '<P>/bin/cli.mjs' run --resume r1",
    'node "<P>"/bin/cli.mjs run task x',
    'node "$PWD/bin/cli.mjs" run task x',
    "node ${CLAUDE_PROJECT_DIR}/bin/cli.mjs run task x",
    '"$CLAUDE_PROJECT_DIR"/bin/cli.mjs run task x',
    "node $(pwd)/bin/cli.mjs run task x",
  ])("defect 137: refuses %s and names the relative form", (cmd) => {
    refused(runHook(dir, "guard-bash.sh", bash(inProject(cmd))));
  });

  it.each([
    "node <P>/node_modules/agent-stack/bin/cli.mjs run task x",
    "node <P>/node_modules/.pnpm/agent-stack@1.0.0/node_modules/agent-stack/bin/cli.mjs run task x",
  ])("defect 137: refuses the dev-dependency path %s and names agent-stack", (cmd) => {
    const r = runHook(dir, "guard-bash.sh", bash(inProject(cmd)));
    refused(r);
    expect(r.stderr).toContain("agent-stack run");
  });

  it("defect 137: refuses ~ and $HOME paths that lead into the project", () => {
    for (const cmd of ["node ~/bin/cli.mjs run task x", 'node "$HOME/bin/cli.mjs" run task x']) {
      refused(runHook(dir, "guard-bash.sh", bash(cmd), { HOME: dir }));
    }
  });

  it("defect 137: refuses a quoted path in a project directory with a space", () => {
    const project = join(home, "my project");
    mkdirSync(project, { recursive: true });
    for (const q of ['"', "'"]) {
      const cmd = `node ${q}${project}/bin/cli.mjs${q} run task x`;
      refused(runHook(dir, "guard-bash.sh", bash(cmd), { CLAUDE_PROJECT_DIR: project }));
    }
  });

  it.each([
    "node bin/cli.mjs run task x",
    "node ./bin/cli.mjs run --resume r1",
    "/usr/local/bin/node bin/cli.mjs run task x",
    "node /abs/bin/cli.mjs run task x",
    "/abs/bin/cli.mjs run --resume r1",
    'node "/abs/my dir/bin/cli.mjs" run task x',
    "node ~/agent-stack/bin/cli.mjs run task x",
    "node <P>-other/bin/cli.mjs run task x",
    "node <P>/../other/bin/cli.mjs run task x",
    "node /abs<P>/bin/cli.mjs run task x",
    "node <P>/bin/cli.mjs run --status",
    "node <P>/bin/cli.mjs run --stats --json | jq .",
    "node '<P>/bin/cli.mjs' run --watch r1",
    "node <P>/bin/cli.mjs update",
    'node bin/cli.mjs run task "why does node <P>/bin/cli.mjs run fail"',
    'git commit -m "node <P>/bin/cli.mjs run task x"',
  ])("defect 137: passes %s", (cmd) => {
    const r = runHook(dir, "guard-bash.sh", bash(inProject(cmd)), { HOME: home });
    expect(r.code).toBe(0);
    expect(r.stderr).toBe("");
  });
});
