/**
 * Brief 11, point 2: an agent does not run `agent-stack init`, `generate` or `update` (they write the switchboard
 * and the generated files). guard-bash refuses them in each form it knows for the driver. Read-only forms pass.
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bash, cleanupProjects, deployHarness, runHook, write } from "./fixture.js";

let dir: string;
let other: string;
beforeAll(() => {
  dir = deployHarness();
  write(dir, "package.json", JSON.stringify({ name: "@pasajero_0/agent-stack" }));
  other = deployHarness();
  write(other, "package.json", JSON.stringify({ name: "my-app" }));
});
afterAll(cleanupProjects);

const guard = (cmd: string, project = dir) => runHook(project, "guard-bash.sh", bash(cmd));

describe("guard-bash: only a human runs init, generate and update", () => {
  it.each([
    "agent-stack update",
    "agent-stack generate",
    "agent-stack init",
    "agent-stack update --force",
    "agent-stack generate --yes ./other",
    "node bin/cli.mjs update",
    "node ./bin/cli.mjs generate",
    "node ../agent-stack/bin/cli.mjs init",
    "pnpm dlx agent-stack@0.6.10 update",
    "pnpm dlx @scope/agent-stack generate",
    "pnpm exec agent-stack update",
    "pnpx agent-stack init",
    "cd sub && agent-stack update",
    "pnpm test; agent-stack generate",
    "echo go | agent-stack update",
    "FOO=1 agent-stack update",
    "(agent-stack update)",
    "git status\nagent-stack update",
    "agent-stack sync",
    "bunx agent-stack update",
    "pnpm agent-stack update",
    "yarn agent-stack update",
    "npx agent-stack generate",
    "node_modules/.bin/agent-stack update",
    "./node_modules/.bin/agent-stack generate",
    "pnpm --silent dlx agent-stack update",
    "pnpm -r exec agent-stack update",
    "npm exec -- agent-stack update",
    "agent-stack update>log",
    "agent-stack update<in",
    "echo `agent-stack update`",
    "echo $(agent-stack update)",
    "agent-stack \\\nupdate",
    "pnpm dlx agent-stack@1 \\\n  generate --yes",
    // A heredoc body that names the command stays refused, as for the driver rule.
    "cat <<EOF\nagent-stack update\nEOF",
  ])("blocks %s", (cmd) => {
    const r = guard(cmd);
    expect(r.code, r.stderr).toBe(2);
  });

  it.each([
    "agent-stack update --dry-run",
    "agent-stack update --help",
    "agent-stack generate -h",
    "agent-stack init --help",
    "pnpm dlx agent-stack@0.6.10 update --dry-run",
    'git commit -m "docs: say that agent-stack update fixes it"',
    'grep -rn "agent-stack generate" docs',
    "echo agent-stack update",
    "grep update agent-stack.log",
    "agent-stack run --status",
    "agent-stack switchboard",
    "agent-stack task-cycle \"fix it\"",
    "pnpm test",
    "docker exec agent-stack update",
    "agent-stack sync --help",
    "agent-stack synchronize",
    "agent-stack updates",
    "grep -n sync docs/x.md",
  ])("passes %s", (cmd) => {
    const r = guard(cmd);
    expect(r.code, r.stderr).toBe(0);
  });

  it.each([
    "node bin/cli.mjs update",
    "node ./bin/cli.mjs generate",
    "node ../agent-stack/bin/cli.mjs init",
    "node bin/cli.mjs sync",
  ])("in the project agent-stack itself: blocks %s", (cmd) => {
    expect(guard(cmd, dir).code).toBe(2);
  });

  it.each(["node packages/foo/bin/cli.mjs init", "node bin/cli.mjs update", "node ./bin/cli.mjs generate"])(
    "in another project: passes %s (its own CLI)",
    (cmd) => {
      const r = guard(cmd, other);
      expect(r.code, r.stderr).toBe(0);
    },
  );

  it("in another project, a cli.mjs inside an agent-stack package is still blocked", () => {
    expect(guard("node node_modules/@pasajero_0/agent-stack/bin/cli.mjs update", other).code).toBe(2);
    expect(guard("agent-stack update", other).code).toBe(2);
  });

  it("with no package.json, the bin/cli.mjs form passes", () => {
    const bare = deployHarness();
    expect(guard("node bin/cli.mjs update", bare).code).toBe(0);
  });

  it("the message says only a human runs it, in their own terminal, and gives the command to copy", () => {
    const r = guard("cd sub && agent-stack update --force");
    expect(r.stderr).toContain("only a human");
    expect(r.stderr).toContain("own terminal");
    expect(r.stderr).toContain("agent-stack update --force");
  });
});

describe("guard-bash: the other ways to the same command (brief 13)", () => {
  // A foreign checkout of this CLI: a folder named Agent-stack, one with any other name, one with a space in its path,
  // and another project's own CLI. Each has its own package.json.
  const root = mkdtempSync(join(tmpdir(), "agent-stack-ways-"));
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const mk = (rel: string, name: string | null): string => {
    const d = join(root, rel);
    mkdirSync(join(d, "bin"), { recursive: true });
    if (name) write(d, "package.json", JSON.stringify({ name }));
    return d;
  };
  const upper = mk("Agent-stack", "agent-stack");
  const scoped = mk("tool-x", "@pasajero_0/agent-stack");
  const spaced = mk("with space/tool-y", "agent-stack");
  const own = mk("other-cli", "other-tool");
  const bare = mk("no-package", null);
  it.each([
    () => `node ${dir}/bin/cli.mjs update`,
    () => `node "${dir}/bin/cli.mjs" update`,
    () => 'node "$PWD/bin/cli.mjs" update',
    () => "node $PWD/bin/cli.mjs sync",
    () => 'node "bin/cli.mjs" update',
    () => '"agent-stack" update',
    () => `node ${dir}/bin/cli.mjs init`,
    () => `node ${dir}/bin/cli.mjs generate --yes`,
    () => "node ${PWD}/bin/cli.mjs update",
    () => "node $(pwd)/bin/cli.mjs update",
    () => "node $CLAUDE_PROJECT_DIR/bin/cli.mjs update",
    () => "node ${CLAUDE_PROJECT_DIR}/bin/cli.mjs update",
    () => "agent-stack 'update'",
    () => "echo go && node '$PWD/bin/cli.mjs' sync",
    () => "node $FOO/bin/cli.mjs update",
    () => 'node "$FOO/bin/cli.mjs" update',
    () => `node ${bare}/bin/cli.mjs update`,
  ])("in the project agent-stack itself: blocks %#", (make) => {
    const r = guard(make());
    expect(r.code, `${make()}: ${r.stderr}`).toBe(2);
  });

  it("blocks a ~ and a $HOME path that lead to an agent-stack package", () => {
    const home = mk("home", null);
    mk("home/checkout", "agent-stack");
    for (const cmd of ["node ~/checkout/bin/cli.mjs update", 'node "$HOME/checkout/bin/cli.mjs" update', "node ${HOME}/checkout/bin/cli.mjs sync"]) {
      const r = runHook(other, "guard-bash.sh", bash(cmd), { HOME: home });
      expect(r.code, `${cmd}: ${r.stderr}`).toBe(2);
    }
  });

  it.each([
    () => `node ${upper}/bin/cli.mjs update`,
    () => `node "${upper}/bin/cli.mjs" sync`,
    () => `node ${scoped}/bin/cli.mjs init`,
    () => `node "${spaced}/bin/cli.mjs" update`,
  ])("from another project: blocks a full path to an agent-stack CLI, in any folder name %#", (make) => {
    const cmd = make();
    const r = guard(cmd, other);
    expect(r.code, `${cmd}: ${r.stderr}`).toBe(2);
  });

  it("from another project: its own CLI by a full path passes", () => {
    for (const cmd of [`node ${own}/bin/cli.mjs update`, `node "${own}/bin/cli.mjs" generate`, `node ${bare}/bin/cli.mjs update`]) {
      const r = guard(cmd, other);
      expect(r.code, `${cmd}: ${r.stderr}`).toBe(0);
    }
  });

  it("from another project: its own CLI by $PWD or a relative path passes", () => {
    for (const cmd of ['node "$PWD/bin/cli.mjs" update', "node $PWD/bin/cli.mjs sync", 'node "bin/cli.mjs" update', "node ./bin/cli.mjs generate"]) {
      const r = guard(cmd, other);
      expect(r.code, `${cmd}: ${r.stderr}`).toBe(0);
    }
  });

  it("an unknown variable: blocked in an agent-stack project, passes in another", () => {
    expect(guard("node $FOO/bin/cli.mjs update", dir).code).toBe(2);
    expect(guard("node $FOO/bin/cli.mjs update", other).code).toBe(0);
    expect(guard('node "${FOO}/bin/cli.mjs" update', other).code).toBe(0);
  });

  it("an unknown variable in a path that names agent-stack still blocks in another project", () => {
    expect(guard("node $FOO/agent-stack/bin/cli.mjs update", other).code).toBe(2);
  });

  it.each(["update", "init", "generate", "sync"])("a path with a space: blocks %s", (verb) => {
    const r = guard(`node "${spaced}/bin/cli.mjs" ${verb}`, other);
    expect(r.code, r.stderr).toBe(2);
  });

  it("a single-quoted path with a space is refused too", () => {
    const r = guard(`node '${spaced}/bin/cli.mjs' update`, other);
    expect(r.code, r.stderr).toBe(2);
    expect(r.stderr).toContain(`node "${spaced}/bin/cli.mjs" update`);
  });

  it("a path with a space to another project's own CLI passes", () => {
    const spacedOwn = mk("with space/own-z", "other-tool");
    const r = guard(`node "${spacedOwn}/bin/cli.mjs" update`, other);
    expect(r.code, r.stderr).toBe(0);
  });

  it.each([
    'node "$PWD/bin/cli.mjs" update --dry-run',
    'node "$PWD/bin/cli.mjs" update --help',
    "node $PWD/bin/cli.mjs sync -h",
    'node "bin/cli.mjs" generate --dry-run',
    '"agent-stack" update --dry-run',
    "node /abs/none/bin/cli.mjs update --help",
  ])("read-only form passes: %s", (cmd) => {
    const r = guard(cmd);
    expect(r.code, r.stderr).toBe(0);
  });

  it("a read-only full path passes", () => {
    expect(guard(`node ${dir}/bin/cli.mjs update --dry-run`).code).toBe(0);
    expect(guard(`node "${spaced}/bin/cli.mjs" update --help`, other).code).toBe(0);
  });

  it.each([
    'git commit -m "docs: agent-stack update fixes it"',
    'git commit -m "docs: node bin/cli.mjs update fixes it"',
    'echo "agent-stack update"',
    `echo 'node "$PWD/bin/cli.mjs" update'`,
    'grep -rn "bin/cli.mjs update" docs',
    'git commit -m "node $PWD/bin/cli.mjs update"',
    `node "$PWD/bin/cli.mjs" run --status`,
  ])("a text in quotes that only names the command passes: %s", (cmd) => {
    const r = guard(cmd);
    expect(r.code, r.stderr).toBe(0);
  });

  it("the message gives the command to copy, with the path whole and no control character", () => {
    const r = guard(`cd sub && node "${spaced}/bin/cli.mjs" update --force`, other);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("only a human");
    expect(r.stderr).not.toContain("\u0002");
    expect(r.stderr).toContain(`node "${spaced}/bin/cli.mjs" update --force`);
    const q = guard('node "$PWD/bin/cli.mjs" update');
    expect(q.stderr).toContain("node $PWD/bin/cli.mjs update");
    expect(guard('"agent-stack" update').stderr).toContain("Ask the human to run: agent-stack update");
  });

  it.each([
    `echo "Don't" && agent-stack update && echo 'all done'`,
    `echo "it's" && agent-stack update && echo 'ok'`,
    `echo "isn't" && node bin/cli.mjs update && echo 'ok'`,
    `echo 'say "hi' && agent-stack update && echo "x"`,
    `echo 'a"b' && agent-stack sync && echo "c"`,
    `echo "it's" && node "$PWD/bin/cli.mjs" update && echo 'ok'`,
  ])("a stray quote in an earlier word does not hide the command: %s", (cmd) => {
    const r = guard(cmd);
    expect(r.code, r.stderr).toBe(2);
  });

  it("a cli.mjs whose folder only ends in bin is not bin/cli.mjs", () => {
    for (const cmd of ["node tools/mybin/cli.mjs update", "node mybin/cli.mjs sync"]) {
      const r = guard(cmd);
      expect(r.code, `${cmd}: ${r.stderr}`).toBe(0);
    }
  });

  it("the bracketed and quoted forms of bin/cli.mjs stay refused", () => {
    for (const cmd of ["(node bin/cli.mjs update)", "(bin/cli.mjs update)", "echo $(node bin/cli.mjs update)", 'node "tools/bin/cli.mjs" update']) {
      expect(guard(cmd).code, cmd).toBe(2);
    }
  });

  it("an absolute path to this project's own CLI is refused", () => {
    expect(guard(`node ${dir}/bin/cli.mjs update`).code).toBe(2);
  });
});
