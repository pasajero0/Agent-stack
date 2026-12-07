// Regression tests for the code-review findings on the MVP gates (each `it` names the finding).
import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { bash, cleanupProjects, deployHarness, edit, git, patchGates, runHook, setMode, write } from "./fixture.js";

afterAll(cleanupProjects);

function repo(): string {
  const dir = deployHarness();
  // The spec-gate tests here check path resolution and the specGate default, not codeBy (drive1).
  patchGates(dir, { codeBy: "anyone" });
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# demo\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

/** Set `run.allowedCommands` (allow1), so verify runs these fixture commands. */
function allowList(dir: string, list: string[]): void {
  const gates = JSON.parse(readFileSync(join(dir, ".claude/gates.json"), "utf-8")) as { run?: Record<string, unknown> };
  patchGates(dir, { run: { ...(gates.run ?? {}), allowedCommands: list } });
}

describe("review fixes", () => {
  it("symlinked project dir: a /private/... file_path still hits the gates", () => {
    // A project reached through a symlink (macOS: /var → /private/var) must not read as "outside".
    const real = repo();
    const link = join(mkdtempSync(join(tmpdir(), "agent-stack-link-")), "proj");
    symlinkSync(real, link);
    const viaReal = edit(join(realpathSync(real), "src/app.ts"));
    expect(runHook(link, "spec-gate.sh", viaReal, { CLAUDE_PROJECT_DIR: link }).code).toBe(2);
    const plan = join(realpathSync(real), ".claude/tmp/A0/subtasks.json");
    write(real, ".claude/tmp/A0/subtasks.json", '{"tasks":[]}');
    expect(runHook(link, "guard-file.sh", edit(plan), { CLAUDE_PROJECT_DIR: link }).code).toBe(2);
  });

  it("missing jq: PreToolUse guards block instead of silently passing", () => {
    const dir = deployHarness();
    const bin = mkdtempSync(join(tmpdir(), "agent-stack-nojq-"));
    for (const tool of ["bash", "dirname", "basename", "cat", "head", "tr", "grep", "paste", "git"]) {
      const which = spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf-8" }).stdout.trim();
      symlinkSync(which, join(bin, tool));
    }
    const env = { PATH: bin };
    for (const hook of ["guard-bash.sh", "guard-file.sh", "spec-gate.sh", "cheat-guard.sh"]) {
      const r = runHook(dir, hook, bash("ls"), env);
      expect(r.code, hook).toBe(2);
      expect(r.stderr, hook).toContain("jq is not on PATH");
    }
  });

  it("installs with flags before the package are caught", () => {
    const dir = deployHarness();
    for (const cmd of ["pnpm add -D vitest", "npm i --save-dev x", "yarn add -D y"]) {
      const r = runHook(dir, "guard-bash.sh", bash(cmd));
      // npm/yarn are forbidden outright in a pnpm repo; pnpm add asks.
      expect(r.code === 2 || JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === "ask", cmd).toBe(true);
    }
    setMode(dir, "autonomous");
    expect(runHook(dir, "guard-bash.sh", bash("pnpm add -D vitest")).code).toBe(2);
  });

  it("the agent cannot merge a PR — merging is the human's approval", () => {
    const dir = deployHarness();
    for (const cmd of ["gh pr merge 12 --squash", "glab mr merge 3", "gh api -X PUT repos/o/r/pulls/12/merge"]) {
      expect(runHook(dir, "guard-bash.sh", bash(cmd)).code, cmd).toBe(2);
    }
    expect(runHook(dir, "guard-bash.sh", bash("gh pr view 12")).code).toBe(0);
    const allow = JSON.parse(readFileSync(join(dir, ".claude/settings.json"), "utf-8")).permissions.allow;
    expect(allow.some((r: string) => r.includes("api"))).toBe(false);
  });

  it("git push behind shell keywords and braces is caught", () => {
    const dir = deployHarness();
    for (const cmd of ["if true; then git push; fi", "for i in 1; do git push; done", "{ git push; }", "! git push"]) {
      expect(runHook(dir, "guard-bash.sh", bash(cmd)).code, cmd).toBe(2);
    }
  });

  it("spec-gate defaults to strict when gates.json lacks the key", () => {
    const dir = repo();
    const file = join(dir, ".claude/gates.json");
    const g = JSON.parse(readFileSync(file, "utf-8"));
    delete g.specGate;
    writeFileSync(file, JSON.stringify(g));
    expect(runHook(dir, "spec-gate.sh", edit(join(dir, "src/app.ts"))).code).toBe(2);
  });

  it("cheat-guard: no lookalike false positives, Playwright forms caught", () => {
    const dir = deployHarness();
    const f = join(dir, "src/a.ts");
    for (const code of ["limit.skip(2)", "submit.only = true", "commit.skip()"]) {
      expect(runHook(dir, "cheat-guard.sh", edit(f, code, "")).code, code).toBe(0);
    }
    for (const code of ["test.describe.only('x', f)", "test.skip('x', f)"]) {
      expect(runHook(dir, "cheat-guard.sh", edit(f, code, "")).code, code).toBe(2);
    }
  });

  it("verify: a command reading stdin does not swallow the next tasks", () => {
    const dir = repo();
    allowList(dir, ["cat", "true"]);
    git(dir, "checkout", "-q", "-b", "A0-work");
    write(
      dir,
      ".claude/tmp/A0/subtasks.json",
      JSON.stringify({ tasks: [{ id: "T1", verify: "cat", passes: false }, { id: "T2", verify: "true", passes: false }] })
    );
    const r = spawnSync(join(dir, ".claude/bin/verify"), [], { cwd: dir, encoding: "utf-8" });
    expect(r.stdout).toContain("PASS T1");
    expect(r.stdout).toContain("PASS T2");
    expect(r.stdout).toContain("2/2 tasks passing");
  });

  it("verify: parallel runs do not lose each other's results", () => {
    const dir = repo();
    allowList(dir, ["sleep"]);
    git(dir, "checkout", "-q", "-b", "A0-work");
    const tasks = Array.from({ length: 4 }, (_, i) => ({ id: `T${i}`, verify: "sleep 0.2", passes: false }));
    write(dir, ".claude/tmp/A0/subtasks.json", JSON.stringify({ tasks }));
    // Each run's output and exit go to the log, so a failure on a loaded CI runner says which run and why.
    const script =
      tasks.map((t) => `{ ${join(dir, ".claude/bin/verify")} ${t.id}; echo "exit $? (${t.id})"; } >"$PWD/.git/out-${t.id}" 2>&1 &`).join("\n") +
      "\nwait";
    const r = spawnSync("bash", ["-c", script], { cwd: dir, encoding: "utf-8" });
    const text = readFileSync(join(dir, ".claude/tmp/A0/subtasks.json"), "utf-8");
    const why = [
      `bash: exit ${String(r.status)}, signal ${String(r.signal)}, ${r.stderr}`,
      ...tasks.map((t) => readFileSync(join(dir, ".git", `out-${t.id}`), "utf-8")),
      `subtasks.json: ${text}`,
      `verify.log: ${readFileSync(join(dir, ".claude/tmp/A0/verify.log"), "utf-8")}`,
    ].join("\n");
    expect(JSON.parse(text).tasks.every((t: { passes: boolean }) => t.passes), why).toBe(true);
  });
});
