// K9: every hook has a known behaviour when it fails itself. A guard that cannot do its job blocks (exit 2, one
// line with the cause and the fix); a helper that cannot do its job exits 0 with one line and never blocks.
import { afterAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "../child-env.js";
import { bash, cleanupProjects, deployHarness, edit, patchGates, type HookResult } from "./fixture.js";

afterAll(cleanupProjects);

const GUARDS = ["arch-guard.sh", "cheat-guard.sh", "guard-bash.sh", "guard-file.sh", "spec-gate.sh"] as const;
const HELPERS = ["post-edit-lint.sh", "session-start-context.sh", "stop-flag-reflect.sh"] as const;

const which = (tool: string): string =>
  spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf-8" }).stdout.trim();
// /bin/bash first: on macOS it is bash 3.2, the oldest bash the hooks must run on.
const BASH = existsSync("/bin/bash") ? "/bin/bash" : which("bash");

/** Run a hook with a raw stdin (not JSON-encoded), so a test can send an empty or broken input. */
function run(dir: string, hook: string, input: string, env: Record<string, string> = {}): HookResult {
  const r = spawnSync(BASH, [join(dir, ".claude/hooks", hook)], {
    input,
    cwd: dir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env },
    encoding: "utf-8",
  });
  return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}

/** A valid input for each hook: the guards and post-edit-lint get a tool call, the others a session. */
function inputFor(dir: string, hook: string): string {
  if (hook === "guard-bash.sh") return JSON.stringify(bash("ls"));
  if (hook === "session-start-context.sh" || hook === "stop-flag-reflect.sh") {
    return JSON.stringify({ session_id: "k9", cwd: dir, source: "startup" });
  }
  return JSON.stringify(edit(join(dir, "src/app.ts"), "import x from 'y';\n", ""));
}

/** A PATH folder with the tools the hooks use, but no jq. */
function pathWithoutJq(dir: string): string {
  const bin = join(dir, "nojq-bin");
  mkdirSync(bin);
  const tools = ["bash", "dirname", "basename", "cat", "head", "tr", "grep", "paste", "git", "sed", "awk", "find",
    "touch", "mkdir", "ls", "wc", "readlink", "ps", "rm"];
  for (const tool of tools) {
    const path = which(tool);
    if (path !== "") symlinkSync(path, join(bin, tool));
  }
  expect(existsSync(join(bin, "jq"))).toBe(false);
  return bin;
}

/** A PATH whose jq fails (exit 5) when its arguments contain `marker`, and is the real jq otherwise. */
function pathWithFailingJq(dir: string, marker: string): string {
  const bin = join(dir, "failjq-bin");
  mkdirSync(bin);
  const fake = join(bin, "jq");
  writeFileSync(fake, `#!/bin/sh\ncase "$*" in *'${marker}'*) exit 5 ;; esac\nexec '${which("jq")}' "$@"\n`);
  chmodSync(fake, 0o755);
  return `${bin}:${process.env.PATH ?? ""}`;
}

function brokenGates(dir: string, kind: "not JSON" | "a folder"): void {
  const file = join(dir, ".claude/gates.json");
  rmSync(file);
  if (kind === "not JSON") writeFileSync(file, "{ \"mode\": ");
  else mkdirSync(file);
}

const lines = (s: string): string[] => s.split(/\r?\n/).filter((l) => l !== "");

function expectGuardBlocks(r: HookResult, hook: string, ...words: string[]): void {
  expect(r.code, `${hook}: ${r.stderr}`).toBe(2);
  expect(lines(r.stderr), hook).toHaveLength(1);
  expect(r.stderr, hook).toMatch(/^Blocked: /);
  for (const w of words) expect(r.stderr, hook).toContain(w);
}

/** A helper exits 0 and prints exactly one line (on stdout, where the human sees it). */
function expectHelperNotes(r: HookResult, hook: string, ...words: string[]): void {
  expect(r.code, `${hook}: ${r.stderr}`).toBe(0);
  expect(lines(r.stdout), hook).toHaveLength(1);
  for (const w of words) expect(r.stdout, hook).toContain(w);
}

describe("K9: a guard that cannot do its job blocks", () => {
  it.each(GUARDS)("K9: %s blocks with no jq on PATH", (hook) => {
    const dir = deployHarness();
    const r = run(dir, hook, inputFor(dir, hook), { PATH: pathWithoutJq(dir) });
    expectGuardBlocks(r, hook, "jq is not on PATH", "Install jq");
  });

  it.each(GUARDS)("K9: %s blocks when gates.json is not JSON", (hook) => {
    const dir = deployHarness();
    brokenGates(dir, "not JSON");
    expectGuardBlocks(run(dir, hook, inputFor(dir, hook)), hook, ".claude/gates.json is not readable JSON", "jq . .claude/gates.json");
  });

  it.each(GUARDS)("K9: %s blocks when gates.json cannot be read (a folder)", (hook) => {
    const dir = deployHarness();
    brokenGates(dir, "a folder");
    expectGuardBlocks(run(dir, hook, inputFor(dir, hook)), hook, ".claude/gates.json is not readable JSON");
  });

  it.each(GUARDS)("K9: %s blocks on an empty input", (hook) => {
    const dir = deployHarness();
    expectGuardBlocks(run(dir, hook, ""), hook, "input is empty or not a JSON object", hook);
  });

  it.each(GUARDS)("K9: %s blocks on a broken input", (hook) => {
    const dir = deployHarness();
    expectGuardBlocks(run(dir, hook, "{\"tool_name\": "), hook, "input is empty or not a JSON object");
  });

  it.each(GUARDS)("K9: %s blocks when it crashes inside (a failing jq call)", (hook) => {
    const dir = deployHarness();
    // arch-guard checks nothing without layers; give it one, so it reads the tool call.
    patchGates(dir, { layers: [{ name: "pure", files: ["src/*"], forbid: ["y"] }] });
    const r = run(dir, hook, inputFor(dir, hook), { PATH: pathWithFailingJq(dir, "tool_") });
    expectGuardBlocks(r, hook, `${hook} stopped with exit 5`);
  });

  it.each(GUARDS)("K9: %s blocks and names the file when gates-lib.sh is missing", (hook) => {
    const dir = deployHarness();
    rmSync(join(dir, ".claude/hooks/gates-lib.sh"));
    expectGuardBlocks(run(dir, hook, inputFor(dir, hook)), hook, "gates-lib.sh is missing or not readable", "agent-stack update");
  });

  it.each(GUARDS)("K9: %s blocks and names the file when gates-lib.sh cannot be read (a folder)", (hook) => {
    const dir = deployHarness();
    const lib = join(dir, ".claude/hooks/gates-lib.sh");
    rmSync(lib);
    mkdirSync(lib);
    expectGuardBlocks(run(dir, hook, inputFor(dir, hook)), hook, "gates-lib.sh is missing or not readable");
  });

  it("K9: a guard still allows a normal call (the checks do not block everything)", () => {
    const dir = deployHarness();
    patchGates(dir, { codeBy: "anyone", specGate: "off" });
    for (const hook of GUARDS) {
      const r = run(dir, hook, inputFor(dir, hook));
      expect(r.code, `${hook}: ${r.stderr}`).toBe(0);
    }
  });
});

describe("K9: a helper that cannot do its job exits 0 and never blocks", () => {
  it.each(HELPERS)("K9: %s exits 0 with one line with no jq on PATH", (hook) => {
    const dir = deployHarness();
    const r = run(dir, hook, inputFor(dir, hook), { PATH: pathWithoutJq(dir) });
    expectHelperNotes(r, hook, "jq is not on PATH");
  });

  it("K9: post-edit-lint exits 0 with one line when gates.json is broken", () => {
    for (const kind of ["not JSON", "a folder"] as const) {
      const dir = deployHarness();
      brokenGates(dir, kind);
      const r = run(dir, "post-edit-lint.sh", inputFor(dir, "post-edit-lint.sh"));
      expectHelperNotes(r, kind, ".claude/gates.json is not readable JSON");
    }
  });

  it("K9: session-start-context exits 0 and warns once when gates.json is broken", () => {
    for (const kind of ["not JSON", "a folder"] as const) {
      const dir = deployHarness();
      brokenGates(dir, kind);
      const r = run(dir, "session-start-context.sh", inputFor(dir, "session-start-context.sh"));
      expect(r.code, r.stderr).toBe(0);
      expect(lines(r.stdout).filter((l) => l.includes(".claude/gates.json is not readable JSON")), kind).toHaveLength(1);
    }
  });

  it("K9: stop-flag-reflect does not read gates.json and exits 0 when it is broken", () => {
    for (const kind of ["not JSON", "a folder"] as const) {
      const dir = deployHarness();
      brokenGates(dir, kind);
      const r = run(dir, "stop-flag-reflect.sh", inputFor(dir, "stop-flag-reflect.sh"));
      expect(r.code, r.stderr).toBe(0);
      expect(r.stdout, kind).toBe("");
    }
  });

  it.each(HELPERS)("K9: %s exits 0 with one line on an empty input", (hook) => {
    const dir = deployHarness();
    expectHelperNotes(run(dir, hook, ""), hook, "input is empty or not a JSON object");
  });

  it.each(HELPERS)("K9: %s exits 0 with one line on a broken input", (hook) => {
    const dir = deployHarness();
    expectHelperNotes(run(dir, hook, "{\"session_id\": "), hook, "input is empty or not a JSON object");
  });

  it.each(["session-start-context.sh", "stop-flag-reflect.sh"])(
    "K9: %s exits 0 with one line when it crashes inside (a failing jq call)",
    (hook) => {
      const dir = deployHarness();
      const r = run(dir, hook, inputFor(dir, hook), { PATH: pathWithFailingJq(dir, "session_id") });
      expectHelperNotes(r, hook, `${hook} stopped with exit 5`);
    }
  );

  it("K9: README has a table row for each hook with its kind", () => {
    const readme = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "README.md"), "utf-8");
    const section = readme.slice(readme.indexOf("### When a hook fails itself"));
    const kinds: Record<string, string> = {
      "arch-guard.sh": "gate", "cheat-guard.sh": "gate", "spec-gate.sh": "gate",
      "guard-bash.sh": "guard", "guard-file.sh": "guard",
      "post-edit-lint.sh": "helper", "session-start-context.sh": "helper", "stop-flag-reflect.sh": "helper",
    };
    expect(Object.keys(kinds).sort()).toEqual([...GUARDS, ...HELPERS].sort());
    for (const [hook, kind] of Object.entries(kinds)) expect(section, hook).toContain(`| \`${hook}\` | ${kind} |`);
  });

  it("K9: post-edit-lint and stop-flag-reflect print their line as a JSON systemMessage", () => {
    const dir = deployHarness();
    for (const hook of ["post-edit-lint.sh", "stop-flag-reflect.sh"]) {
      const out = JSON.parse(run(dir, hook, "").stdout) as { systemMessage?: unknown };
      expect(typeof out.systemMessage, hook).toBe("string");
    }
  });
});
