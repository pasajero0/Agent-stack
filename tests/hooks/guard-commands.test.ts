/**
 * Brief 11, point 2: an agent does not run `agent-stack init`, `generate` or `update` (they write the switchboard
 * and the generated files). guard-bash refuses them in each form it knows for the driver. Read-only forms pass.
 */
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
