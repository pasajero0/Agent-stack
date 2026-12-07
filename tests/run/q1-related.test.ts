/**
 * Q1: commands.related. The checks step adds one item after the task verify when the key is set and the task changed
 * source files; the command's {files} is the changed source files, shell-quoted.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadRunConfig } from "../../src/run/config.js";
import { relatedCommand } from "../../src/run/engine/test-files.js";
import { startRun } from "../../src/run/engine/index.js";
import { cleanupProjects, git, patchGates, write } from "../hooks/fixture.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);

const ROUTING: unknown = JSON.parse(readFileSync(new URL("../../templates/claude/_routing.json", import.meta.url), "utf8"));

describe("Q1: relatedCommand", () => {
  const globs = ["tests/*"];
  it("Q1: {files} becomes the quoted source files; test files are left out", () => {
    expect(relatedCommand("pnpm vitest related --run {files}", ["src/a.ts", "tests/a.test.ts", "my file.ts"], globs)).toBe(
      "pnpm vitest related --run './src/a.ts' './my file.ts'"
    );
  });

  it("Q1: no command, or no source file, gives an empty command", () => {
    expect(relatedCommand(undefined, ["src/a.ts"], globs)).toBe("");
    expect(relatedCommand("  ", ["src/a.ts"], globs)).toBe("");
    expect(relatedCommand("x {files}", [], globs)).toBe("");
    expect(relatedCommand("x {files}", ["README.md", "tests/a.test.ts"], globs)).toBe("");
  });

  it("Q1: a <name>.config.<ext> file is left out; with no other source file there is no command", () => {
    expect(relatedCommand("x {files}", ["vitest.config.ts"], globs)).toBe("");
    expect(relatedCommand("x {files}", ["vitest.config.ts", "src/a.ts"], globs)).toBe("x './src/a.ts'");
    expect(relatedCommand("x {files}", ["sub/tsup.config.mjs", "commitlint.config.js"], globs)).toBe("");
  });
});

describe("Q1: the config reads commands.related", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "q1-related-"));
    mkdirSync(join(dir, ".claude"), { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const gates = (commands: unknown) => writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ routing: ROUTING, commands }));

  it("Q1: related is read when set, and absent when missing or empty", () => {
    gates({ test: "t", lint: "", related: "pnpm vitest related --run {files}" });
    expect(loadRunConfig(dir).commands.related).toBe("pnpm vitest related --run {files}");
    gates({ test: "t", lint: "" });
    expect(loadRunConfig(dir).commands.related).toBeUndefined();
    gates({ test: "t", lint: "", related: " " });
    expect(loadRunConfig(dir).commands.related).toBeUndefined();
  });

  it("Q1: a related that is not a string refuses the run", () => {
    gates({ test: "t", lint: "", related: 5 });
    expect(() => loadRunConfig(dir)).toThrow(/commands\.related/);
  });
});

describe("Q1: the related check item", () => {
  afterEach(() => cleanupProjects());
  const LIST = ["true", "bash .git/test.sh", "bash .git/rel.sh", ".claude/bin/health", ".claude/bin/trace"];
  function stubbed(related: boolean): Repo {
    const r = repo({
      test: "bash .git/test.sh",
      run: { allowedCommands: LIST },
      extra: { testGlobs: ["tests/*.test.ts"], commands: { test: "bash .git/test.sh", lint: "" } },
    });
    write(r.dir, ".git/test.sh", "#!/usr/bin/env bash\nexit 0\n");
    write(r.dir, ".git/rel.sh", "#!/usr/bin/env bash\nexit 0\n");
    if (related) patchGates(r.dir, { commands: { test: "bash .git/test.sh", lint: "", related: "bash .git/rel.sh {files}" } });
    git(r.dir, "add", "-A");
    git(r.dir, "commit", "-q", "--allow-empty", "-m", "chore: gates");
    return r;
  }
  const cmds = (r: Repo): string[] => r.run().tasks.find((t) => t.id === "task-1")?.checks.map((c) => c.cmd).filter((c) => !c.startsWith("(empty")) ?? [];

  it("Q1: with related set and a source file changed, the item runs after the test command", async () => {
    const r = stubbed(true);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh", "bash .git/rel.sh './src/a.ts'"]);
  });

  it("Q1: with related set and only a doc changed, there is no item", async () => {
    const r = stubbed(true);
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh"]);
  });

  it("Q1: without related, a source change adds no item", async () => {
    const r = stubbed(false);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC }), text(r)).toBe(0);
    expect(cmds(r)).toEqual(["bash .git/test.sh"]);
  });
});
