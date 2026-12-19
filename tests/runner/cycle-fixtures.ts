/** A temp git project with a switchboard, and a fake `callRole`, for the runner tests. */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HOOKS_BLOCK } from "../../src/claude/hooks-block.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { Answer, Deps, RoleAnswer, RoleRequest, Task } from "../../src/runner/types.js";
import { spawnSync } from "../child-env.js";
import { project, type Json } from "./fixtures.js";

const GUARD_FILE = fileURLToPath(new URL("../../templates/claude/hooks/guard-file.sh", import.meta.url));
const GATES_LIB = fileURLToPath(new URL("../../templates/claude/hooks/gates-lib.sh", import.meta.url));
const ALLOWED = fileURLToPath(new URL("../../templates/claude/bin/allowed", import.meta.url));

/**
 * The machine of a test that is not about the machine: no keep awake, an empty process list, no load. Fakes through `Deps`,
 * so the test does not depend on the environment, on `ps` or on the load of the computer.
 */
export function quiet(): Pick<Deps, "keepAwake" | "processes" | "load"> {
  return {
    keepAwake: () => () => undefined,
    processes: { read: () => [], readAsync: () => Promise.resolve([]), kill: () => undefined, markCheck: () => null },
    load: { read: () => null, sleep: () => Promise.resolve(), minuteMs: 60_000, pollMs: 15_000, holdMs: 60_000 },
  };
}

/** The steps of most tests: a role writes, two commands check, a role reads, then the commit. */
export const STEPS: Json[] = [
  { step: "code", role: "implementer" },
  { step: "checks", run: ["test", "task-verify"], onRed: "code" },
  { step: "review", role: "code-reviewer", onRed: "code" },
  { step: "commit", onRed: "code" },
];

export const workflows = (steps: Json[] = STEPS, rest: Json = {}): Json => ({
  "task": { attempts: 2, steps, ...rest },
});

/** `mark.sh x` adds the line x to the log; `good.sh` is red, with a text, until work.txt says good. */
const SCRIPTS: Record<string, string> = {
  "mark.sh": 'mkdir -p .claude/tmp\necho "$1" >> .claude/tmp/log\n',
  "good.sh": 'mkdir -p .claude/tmp\necho good >> .claude/tmp/log\nif grep -q good work.txt; then exit 0; fi\necho "FAIL work.txt is not good"\nexit 1\n',
  "slow.sh": "mkdir -p .claude/tmp\ntouch .claude/tmp/started\nsleep 20\ntouch .claude/tmp/finished\n",
};

export const GATES: Json = {
  baseBranch: "main",
  routing: JSON.parse(readFileSync(new URL("../../templates/claude/_routing.json", import.meta.url), "utf8")) as Json,
  commands: {
    test: "sh good.sh",
    lint: "sh mark.sh lint",
    generate: ["sh mark.sh gen-1", "sh mark.sh gen-2"],
    slow: "sh slow.sh",
    related: "sh mark.sh {files}",
    each: "sh mark.sh {file}",
  },
  lintMatch: ["*.ts"],
  testGlobs: ["*.test.*"],
  run: { allowedCommands: ["sh good.sh", "sh mark.sh", "sh slow.sh", "true", "test", "grep"] },
};

export function git(dir: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

export function put(dir: string, rel: string, text: string): void {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

/**
 * The guard of the switchboard, registered as `agent-stack generate` registers it: the settings, and the hook file with the
 * executable bit. Every temp repo has it, so that a test of an older behaviour does not meet the warning "the guard is off".
 */
function registerGuard(dir: string): void {
  mkdirSync(join(dir, ".claude/hooks"), { recursive: true });
  put(dir, ".claude/settings.json", JSON.stringify({ hooks: { PreToolUse: HOOKS_BLOCK.PreToolUse } }, null, 2));
  // The real guard file of the template: a guard that does not know the switchboard is not a guard.
  copyFileSync(GUARD_FILE, join(dir, ".claude/hooks/guard-file.sh"));
  chmodSync(join(dir, ".claude/hooks/guard-file.sh"), 0o755);
  // The library that the hooks source: a project that has the guard has it, and the start refuses one that does not.
  copyFileSync(GATES_LIB, join(dir, ".claude/hooks/gates-lib.sh"));
}

/** On the branch feat/x, clean; `.agents/` and `.claude/` are ignored by git, as on the machine of the Owner. */
export function repo(files: { workflows?: Json | string; gates?: Json } = {}): string {
  const dir = project({ workflows: files.workflows ?? workflows(), gates: files.gates ?? GATES });
  mkdirSync(join(dir, ".claude", "bin"), { recursive: true });
  copyFileSync(ALLOWED, join(dir, ".claude", "bin", "allowed"));
  chmodSync(join(dir, ".claude", "bin", "allowed"), 0o755);
  put(dir, ".agents/skills/tdd/SKILL.md", "Write the test first.\n");
  mkdirSync(join(dir, ".claude", "skills"));
  symlinkSync("../../.agents/skills/tdd", join(dir, ".claude", "skills", "tdd"));
  for (const [name, text] of Object.entries(SCRIPTS)) put(dir, name, text);
  put(dir, ".gitignore", ".agents/\n.claude/\n");
  put(dir, "old.txt", "old\n");
  registerGuard(dir);
  git(dir, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"], ["core.hooksPath", ".claude/git-hooks"]]) {
    git(dir, "config", k!, v!);
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: start");
  git(dir, "checkout", "-q", "-b", "feat/x");
  return dir;
}

/** A git hook of the temp repo. */
export function hook(dir: string, name: string, body: string): void {
  put(dir, `.claude/git-hooks/${name}`, `#!/bin/sh\n${body}\n`);
  chmodSync(join(dir, ".claude/git-hooks", name), 0o755);
}

export const log = (dir: string): string[] => {
  const path = join(dir, ".claude", "tmp", "log");
  return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n") : [];
};

export const commits = (dir: string): number => Number(git(dir, "rev-list", "--count", "HEAD"));
export const committedFiles = (dir: string, sha = "HEAD"): string[] =>
  git(dir, "show", "--name-only", "--no-renames", "--format=", sha).split("\n").filter((l) => l !== "");

/** What a role does in one call: it may write files, and it answers. */
export type Play = (call: RoleRequest) => RoleAnswer | Promise<RoleAnswer>;

export const ok: RoleAnswer = { kind: "ok" };
export const writes =
  (dir: string, text = "good\n", answer: RoleAnswer = { kind: "ok", commit: { type: "feat", subject: "add the work" } }, also?: () => void): Play =>
  () => {
    put(dir, "work.txt", text);
    also?.();
    return answer;
  };

/**
 * The verify a test gives by default: the one of most tests, unless the workflow has no step that runs `task-verify`;
 * the start refuses a verify that no step would run, so a workflow of that kind gets none.
 */
export function defaultVerify(dir: string, workflow: string): string {
  const verify = "grep -q good work.txt";
  try {
    const all = JSON.parse(readFileSync(join(dir, ".agents/switchboard/workflows.json"), "utf8")) as Record<string, { steps?: { run?: string[] }[] }>;
    const steps = all[workflow]?.steps;
    if (steps === undefined) return verify;
    return steps.some((s) => (s.run ?? []).includes("task-verify")) ? verify : "";
  } catch {
    return verify;
  }
}

/** Runs the cycle with a list of plays for each role, one per call; a role with no play left answers ok. */
export async function play(
  dir: string,
  plays: Record<string, Play[]>,
  more: { task?: Partial<Task>; workflow?: string; signal?: AbortSignal } = {},
): Promise<{ answer: Answer; calls: RoleRequest[] }> {
  const calls: RoleRequest[] = [];
  const left = new Map(Object.entries(plays).map(([role, list]) => [role, [...list]]));
  const answer = await runWorkflow(
    {
      projectDir: dir,
      workflow: more.workflow ?? "task",
      task: { id: "t1", text: "Write the work file", verify: defaultVerify(dir, more.workflow ?? "task"), ...more.task },
      ...(more.signal ? { signal: more.signal } : {}),
    },
    {
      ...quiet(),
      callRole: async (call) => {
        calls.push(call);
        return (await left.get(call.name)?.shift()?.(call)) ?? ok;
      },
    },
  );
  return { answer, calls };
}

/** The steps of the records as `name#attempt outcome`. */
export const trail = (a: Answer): string[] => (a.kind === "refused" ? [] : a.steps.map((s) => `${s.step}#${s.attempt} ${s.outcome}`));
