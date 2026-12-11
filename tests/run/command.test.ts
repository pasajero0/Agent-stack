import { afterEach, describe, expect, it } from "vitest";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { toolVersion } from "../../src/shared/tool-version.js";
import { commandName, HARNESS_FLOOR, requireHarness } from "../../src/run/core/config/command.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A temp folder with a cli.mjs, and a bin folder for PATH. */
function layout(name = "pkg"): { cli: string; bin: string } {
  // The real path: macOS's tmpdir is a symlink (/var → /private/var), and the name follows symlinks.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "as-cmd-")));
  dirs.push(root);
  const pkg = join(root, name);
  mkdirSync(join(pkg, "bin"), { recursive: true });
  const cli = join(pkg, "bin", "cli.mjs");
  writeFileSync(cli, "");
  const bin = join(root, "path-bin");
  mkdirSync(bin);
  return { cli, bin };
}

describe("command name (AC-73)", () => {
  it("v04 AC-73: agent-stack when the one on PATH is the running cli.mjs through a symlink", () => {
    const { cli, bin } = layout();
    symlinkSync(cli, join(bin, "agent-stack"));
    chmodSync(cli, 0o755);
    expect(commandName(["node", cli], { PATH: bin })).toBe("agent-stack");
  });

  it("v04 AC-73: agent-stack when a shim on PATH prints the same version, node <path> when it does not", () => {
    const { cli, bin } = layout();
    const shim = join(bin, "agent-stack");
    writeFileSync(shim, `#!/bin/sh\necho ${toolVersion()}\n`);
    chmodSync(shim, 0o755);
    expect(commandName(["node", cli], { PATH: bin })).toBe("agent-stack");
    writeFileSync(shim, "#!/bin/sh\necho 0.0.1\n");
    expect(commandName(["node", cli], { PATH: bin })).toBe(`node ${cli}`);
  });

  it("v04 AC-73: node <path> with nothing on PATH, and a path with a space is quoted", () => {
    const { cli } = layout("my pkg");
    expect(commandName(["node", cli], { PATH: "" })).toBe(`node '${cli}'`);
  });

  it("v04 AC-73: agent-stack when the driver does not run from cli.mjs (tests, an import)", () => {
    expect(commandName(["node", "/x/vitest.mjs"], { PATH: "" })).toBe("agent-stack");
  });

  it("defect 137: node bin/cli.mjs when the CLI file is inside the project directory", () => {
    const { cli } = layout();
    const project = dirname(dirname(cli));
    expect(commandName(["node", cli], { PATH: "" }, project)).toBe("node bin/cli.mjs");
  });

  it("defect 137: the relative form wins over an agent-stack on PATH, and follows a symlinked project", () => {
    const { cli, bin } = layout();
    symlinkSync(cli, join(bin, "agent-stack"));
    chmodSync(cli, 0o755);
    const link = join(dirname(bin), "link");
    symlinkSync(dirname(dirname(cli)), link);
    expect(commandName(["node", cli], { PATH: bin }, link)).toBe("node bin/cli.mjs");
  });

  it("defect 137: a CLI in a sibling folder whose name starts like the project's is not inside it", () => {
    const { cli } = layout("pkg-other");
    const project = join(dirname(dirname(dirname(cli))), "pkg");
    mkdirSync(project);
    expect(commandName(["node", cli], { PATH: "" }, project)).toBe(`node ${cli}`);
  });

  it("defect 137: a CLI inside the project but not at <project>/bin/cli.mjs gets no relative form", () => {
    const { cli } = layout();
    const project = dirname(dirname(dirname(cli)));
    expect(commandName(["node", cli], { PATH: "" }, project)).toBe(`node ${cli}`);
  });

  it.each([
    "node_modules/agent-stack",
    "node_modules/.pnpm/agent-stack@1.0.0/node_modules/agent-stack",
  ])("defect 137: a dev dependency under %s prints agent-stack", (name) => {
    const { cli } = layout(name);
    const project = dirname(dirname(cli)).slice(0, -(name.length + 1));
    expect(commandName(["node", cli], { PATH: "" }, project)).toBe("agent-stack");
  });

  it("defect 137: a CLI under node_modules outside the project prints agent-stack", () => {
    const { cli, bin } = layout("lib/node_modules/agent-stack");
    expect(commandName(["node", cli], { PATH: "" }, bin)).toBe("agent-stack");
  });
});

describe("harness floor (AC-72)", () => {
  function project(manifest: string | null): string {
    const dir = mkdtempSync(join(tmpdir(), "as-floor-"));
    dirs.push(dir);
    mkdirSync(join(dir, ".claude"));
    if (manifest !== null) writeFileSync(join(dir, ".claude", ".harness.json"), manifest);
    return dir;
  }

  it("v04 AC-72: a harness at or above the floor passes; numbers compare part by part", () => {
    expect(() => requireHarness(project(JSON.stringify({ templateVersion: HARNESS_FLOOR })))).not.toThrow();
    expect(() => requireHarness(project(JSON.stringify({ templateVersion: "0.10.0" })))).not.toThrow();
  });

  it("v04 AC-72: an older harness is refused with code 1 and the update hint", () => {
    expect(() => requireHarness(project(JSON.stringify({ templateVersion: "0.4.0" })))).toThrow(
      /The harness is 0\.4\.0; this driver needs 0\.6\.0 or later: run agent-stack update, then commit \.claude\//
    );
  });

  it.each([null, "{ not json", JSON.stringify({}), JSON.stringify({ templateVersion: "0.4" })])(
    "v04 AC-72: a missing or unreadable version counts as missing: %s",
    (m) => {
      expect(() => requireHarness(project(m))).toThrow(/The harness is missing; this driver needs/);
    }
  );
});
