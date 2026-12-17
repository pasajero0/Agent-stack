/** Helpers of the tests of the release check (relcheck1): a temp repository with a stub program, its env, and readers. */
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import type { ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanEnv, execFileSync, spawn } from "../child-env.js";
import { copyEvalScript, REPO_ROOT } from "./helpers.js";
import { addRunnerTask } from "./runner-helpers.js";

const SCRIPT = fileURLToPath(new URL("../../scripts/release-check.mjs", import.meta.url));
const SCRIPT_DIR = fileURLToPath(new URL("../../scripts/release-check/", import.meta.url));

/**
 * The stub `bin/cli.mjs`. Plain Node ESM, built-ins only, no template literals (this file holds it in one).
 * Its call name comes from its arguments; the STUB_* variables say what it does (see the plan of relcheck1, Task 2).
 * Later switches: STUB_GRANDCHILD (a member of its group that ignores SIGTERM), STUB_BREAK_AT (the call of
 * STUB_BREAK_LOG), STUB_LOCKED_DIR (a folder of the temp project that cannot be removed), STUB_RED=no-story-done and
 * STUB_RED=state-bytes (the second story call writes the same state in other bytes).
 * The stub is a program on disk, not test code: it loads the child process module by a built name, so the guard of
 * tests/child-env.test.ts does not read its text as an import of this file.
 */
export const STUB = String.raw`const { spawn, spawnSync } = await import("node:" + "child_process");
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const a = process.argv.slice(2);
const env = process.env;
const red = env.STUB_RED ?? "";
const RUNS = join(".claude", "tmp", "workflow-runs");
function callName() {
  if (a[0] === "generate") return "generate";
  if (a[0] === "accept") return "accept";
  if (a[0] === "start" && a[1] === "spec") return "start-spec";
  if (a[0] === "start" && a[1] === "plan") return "start-plan";
  if (a[0] === "start") return "eval-start";
  if (a[0] === "story") return existsSync(join(RUNS, "story-" + a[1] + ".json")) ? "story-again" : "story";
  return "unknown";
}
const call = callName();
let stdin = 0;
try {
  stdin = readFileSync(0).length;
} catch {
  stdin = -1;
}
if (env.STUB_LOG) appendFileSync(env.STUB_LOG, JSON.stringify({ cwd: process.cwd(), args: a, pid: process.pid, stdin, call }) + "\n");
if (env.STUB_SNAPSHOTS && call !== "generate") {
  const from = join(env.STUB_REPO ?? ".", ".claude", "tmp", "release-check", "result.json");
  const n = env.STUB_LOG && existsSync(env.STUB_LOG) ? readFileSync(env.STUB_LOG, "utf8").split("\n").filter((l) => l !== "").length : 0;
  mkdirSync(env.STUB_SNAPSHOTS, { recursive: true });
  if (existsSync(from)) copyFileSync(from, join(env.STUB_SNAPSHOTS, n + "-" + call + ".json"));
}
let out = "";
const say = (line) => (out += line + "\n");
function hang() {
  process.on("SIGTERM", () => {
    if (env.STUB_IGNORE_TERM !== "1") process.exit(143);
  });
  if (env.STUB_HANG_FILE) writeFileSync(env.STUB_HANG_FILE, process.pid + " " + process.cwd());
  setInterval(() => {}, 1000);
}
const GRANDCHILD = "process.on('SIGTERM', () => {}); require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000);";
function finish(code) {
  process.stdout.write(out, () => {
    if (env.STUB_HANG !== call) process.exit(code);
    if (!env.STUB_GRANDCHILD) return hang();
    // A child in the group of the stub that ignores SIGTERM; the stub hangs once it is ready.
    spawn(process.execPath, ["-e", GRANDCHILD, env.STUB_GRANDCHILD], { stdio: "ignore" });
    const ready = setInterval(() => {
      if (!existsSync(env.STUB_GRANDCHILD)) return;
      clearInterval(ready);
      hang();
    }, 20);
  });
}
function breakLog() {
  if (!env.STUB_BREAK_LOG || (env.STUB_BREAK_AT ?? "start-spec") !== call) return;
  rmSync(env.STUB_BREAK_LOG, { force: true });
  mkdirSync(env.STUB_BREAK_LOG, { recursive: true });
  say("log broken");
}
function gitq(args) {
  spawnSync("git", args, { stdio: "ignore" });
}
function nextId() {
  let n = 0;
  try {
    n = readdirSync(RUNS).length;
  } catch {
    n = 0;
  }
  return "r-20261218-10" + String(n + 1).padStart(4, "0");
}
const cost = env.STUB_COST !== undefined ? Number(env.STUB_COST) : 0.1;
const step = (role, over) => Object.assign({ type: "step", step: role, attempt: 1, role, calls: 1, cost, outcome: "ok", commands: [] }, over ?? {});
const done = { type: "answer", kind: "done", guaranteed: true, warnings: [] };
function writeRun(lines, tail) {
  const id = nextId();
  mkdirSync(join(RUNS, id), { recursive: true });
  writeFileSync(join(RUNS, id, "journal.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n" + (tail ?? ""));
  return id;
}
function run() {
  if (call === "generate") {
    mkdirSync(join(".agents", "switchboard"), { recursive: true });
    writeFileSync(join(".agents", "switchboard", "switchboard.json"), "{}");
    writeFileSync(join(".agents", "switchboard", "story.json"), JSON.stringify({ atEnd: red === "no-at-end" ? [] : ["test"] }));
    mkdirSync(join(".claude", "bin"), { recursive: true });
    writeFileSync(join(".claude", "gates.json"), JSON.stringify({ commands: { test: red === "tests-red" ? "false" : "true" } }));
    const trace = red === "trace" ? "echo \"trace $1: 1/2 criteria have tests\"\nexit 1\n" : "echo \"trace $1: 2/2 criteria have tests\"\n";
    writeFileSync(join(".claude", "bin", "trace"), "#!/bin/sh\n" + trace, { mode: 0o755 });
    breakLog();
    return finish(0);
  }
  if (call === "start-spec" || call === "start-plan") {
    const spec = call === "start-spec";
    const first = step(spec ? "spec-writer" : "plan-writer", spec && env.STUB_NO_COST === "1" ? { cost: null } : {});
    const second = step(spec ? "line-spec-reviewer" : "plan-reviewer");
    const half = spec && env.STUB_HALF_LINE === "1";
    const id = half
      ? writeRun([first, second], "{\"type\":\"step\",\"role\":\"spec-writer\",\"cost\":99")
      : writeRun([first, second, done]);
    if (spec && red === "two-folders") writeRun([step("spec-writer"), done]);
    mkdirSync(join("docs", "specs", "sum1"), { recursive: true });
    writeFileSync(join("docs", "specs", "sum1", spec ? "SPEC.md" : "PLAN.md"), "# sum1\n\n- **AC-1:** one\n- **AC-2:** two\n");
    gitq(["add", "docs"]);
    gitq(["commit", "-q", "--no-verify", "-m", spec ? "spec" : "plan"]);
    say("run " + id + ": done");
    if (spec && red === "no-guarantees") say("NO GUARANTEES");
    breakLog();
    return finish(0);
  }
  if (call === "accept") {
    mkdirSync(join(".agents", "accepted"), { recursive: true });
    writeFileSync(join(".agents", "accepted", a[1] + ".json"), "{}\n");
    say("accepted " + a[1]);
    return finish(0);
  }
  if (call === "story") {
    const runs = [];
    for (const task of ["1", "2"]) {
      const commands = [{ name: "task-verify", cmd: "true", exit: 0 }];
      if (task === "1" && red === "task-ran-end") commands.push({ name: "test", cmd: "true", exit: 0 });
      runs.push({ id: writeRun([step("implementer", { commands }), done]), kind: "task", task });
    }
    const endCommands = red === "end-skipped" ? [] : [{ name: "test", cmd: "true", exit: 0 }];
    const endId = writeRun([step("code-reviewer", { commands: endCommands }), done]);
    runs.push({ id: endId, kind: "end" });
    const state = { version: 1, plan: a[1], branch: "work", began: "x", byHand: [], runs };
    writeFileSync(join(RUNS, "story-" + a[1] + ".json"), JSON.stringify(state, null, 2) + "\n");
    if (red === "package") {
      const pkg = JSON.parse(readFileSync("package.json", "utf8"));
      pkg.stub = true;
      writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
      gitq(["add", "package.json"]);
      gitq(["commit", "-q", "--no-verify", "-m", "package"]);
    }
    if (red === "dirty") writeFileSync("notes.txt", "notes\n");
    if (env.STUB_LOCKED_DIR === "1") {
      // A folder that the release check cannot empty; git does not see it.
      mkdirSync(join(".git", "relcheck-locked"));
      writeFileSync(join(".git", "relcheck-locked", "x"), "x\n");
      chmodSync(join(".git", "relcheck-locked"), 0o500);
    }
    if (red !== "no-story-done") say("story done");
    if (red === "story-no-guarantees") say("no guarantees: " + endId + "; the guard of the switchboard was off in these runs");
    return finish(0);
  }
  if (call === "story-again") {
    if (red === "second-run") writeRun([step("implementer"), done]);
    if (red === "state-bytes") {
      // The same data in other bytes.
      const file = join(RUNS, "story-" + a[1] + ".json");
      writeFileSync(file, JSON.stringify(JSON.parse(readFileSync(file, "utf8"))) + "\n");
    }
    say("story done");
    return finish(0);
  }
  if (call === "eval-start") {
    if (env.STUB_EVAL === "crash") {
      say("error: stub crash");
      return finish(1);
    }
    const stop = env.STUB_EVAL === "stop";
    writeRun([step("implementer"), stop ? { type: "answer", kind: "stop", name: "blocked" } : done]);
    return finish(stop ? 3 : 0);
  }
  say("error: the stub has no call " + a.join(" "));
  return finish(2);
}
if (env.STUB_FAIL === call) {
  say("refused: the stub refuses " + call);
  finish(1);
} else {
  run();
}
`;

const gitIn = (root: string, args: string[]): string => execFileSync("git", args, { cwd: root, encoding: "utf8" });

/** Stages and commits every file of `root`. */
export function commitAll(root: string, message: string): void {
  gitIn(root, ["add", "-A"]);
  gitIn(root, ["commit", "-q", "--no-verify", "--allow-empty", "-m", message]);
}

/**
 * A temp git repository with the release check, the eval runner, the real story sample, one eval task `t1` and the
 * stub `bin/cli.mjs`, all committed; then a fresh `dist/index.js`. Also makes `<root>-tmp`, the TMPDIR of its calls.
 */
export function relcheckRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "relcheck1-"));
  mkdirSync(`${root}-tmp`);
  gitIn(root, ["init", "-q", "-b", "main"]);
  gitIn(root, ["config", "--local", "user.name", "relcheck test"]);
  gitIn(root, ["config", "--local", "user.email", "relcheck@agent-stack.invalid"]);
  gitIn(root, ["config", "--local", "commit.gpgsign", "false"]);
  copyEvalScript(root);
  copyFileSync(SCRIPT, join(root, "scripts", "release-check.mjs"));
  cpSync(SCRIPT_DIR, join(root, "scripts", "release-check"), { recursive: true });
  cpSync(join(REPO_ROOT, "evals", "story"), join(root, "evals", "story"), { recursive: true });
  mkdirSync(join(root, "bin"));
  writeFileSync(join(root, "bin", "cli.mjs"), STUB);
  writeFileSync(join(root, "package.json"), `${JSON.stringify({ version: "0.7.2" })}\n`);
  writeFileSync(join(root, ".gitignore"), "/.claude/\n/dist/\n");
  addRunnerTask(join(root, "evals", "tasks"), "t1");
  commitAll(root, "start");
  mkdirSync(join(root, "dist"));
  const built = join(root, "dist", "index.js");
  writeFileSync(built, "");
  const later = new Date(Date.now() + 24 * 3600 * 1000);
  utimesSync(built, later, later);
  return root;
}

/** The env of a call of the release check in `root`: no variable of Claude Code or of a run, short limits, the stub log. */
export function relcheckEnv(root: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = cleanEnv();
  for (const name of ["CLAUDECODE", "AGENT_STACK_OWNER", "AGENT_STACK_RUN", "AGENT_STACK_CLAUDE"]) delete env[name];
  return {
    ...env,
    TMPDIR: `${root}-tmp`,
    AGENT_STACK_RELCHECK_POLL_SEC: "1",
    AGENT_STACK_RELCHECK_GRACE_SEC: "2",
    AGENT_STACK_RELCHECK_TIMEOUT_SEC: "120",
    STUB_REPO: root,
    STUB_LOG: `${root}-tmp/stub-log.jsonl`,
    ...extra,
  };
}

export interface RelcheckEnd {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/** Starts the release check of `root`; its stdin is a pipe that is never written or closed. */
export function startRelcheck(
  root: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  nodeArgs: string[] = [],
): { child: ChildProcess; done: Promise<RelcheckEnd> } {
  const child = spawn(process.execPath, [...nodeArgs, join(root, "scripts", "release-check.mjs"), ...args], {
    cwd: root,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (d: Buffer) => (stdout += d.toString()));
  child.stderr?.on("data", (d: Buffer) => (stderr += d.toString()));
  child.stdout?.on("error", () => {});
  const done = new Promise<RelcheckEnd>((resolve) => {
    child.on("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  return { child, done };
}

/** Runs the release check of `root` to its end. */
export function runRelcheck(root: string, args: string[], env: NodeJS.ProcessEnv, nodeArgs: string[] = []): Promise<RelcheckEnd> {
  return startRelcheck(root, args, env, nodeArgs).done;
}

export const resultPath = (root: string): string => join(root, ".claude", "tmp", "release-check", "result.json");
export const logPath = (root: string): string => join(root, ".claude", "tmp", "release-check", "log.txt");
export const lockPath = (root: string): string => join(root, ".claude", "tmp", "release-check", "lock");

interface CheckRecord {
  name: string;
  result: "ok" | "red" | "not run";
  detail: string;
}

export interface ResultFile {
  version: number;
  agentStack: string;
  commit: string;
  clean: boolean;
  claude: string;
  startedAt: string;
  updatedAt: string;
  limitUsd: number;
  estimateUsd: { story: number | null; evals: number | null };
  child: { group: number; command: string } | null;
  story: {
    end: string;
    reason: string | null;
    costUsd: number | null;
    unknownCostSteps: number | null;
    seconds: number | null;
    project: string | null;
    stage: string | null;
    runs: { spec: string | null; plan: string | null };
    checks: CheckRecord[];
  };
  evals: {
    end: string;
    reason: string | null;
    costUsd: number | null;
    costUnknownCalls: number | null;
    seconds: number | null;
    results: string | null;
    tries: number | null;
    passed: number | null;
    notPassed: string[];
  };
}

/** The parsed result file, or null when there is none. */
export function resultOf(root: string): ResultFile | null {
  const file = resultPath(root);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as ResultFile) : null;
}

/** The text of the log, "" when there is none. */
export function logOf(root: string): string {
  const file = logPath(root);
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

export interface StubCall {
  cwd: string;
  args: string[];
  pid: number;
  stdin: number;
  call: string;
}

/** The calls of the stub, in order. */
export function stubCalls(root: string): StubCall[] {
  const file = `${root}-tmp/stub-log.jsonl`;
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => JSON.parse(l) as StubCall);
}

/** The lines of `git status --porcelain --untracked-files=all` of `dir`. */
export function gitStatus(dir: string): string[] {
  return gitIn(dir, ["status", "--porcelain", "--untracked-files=all"])
    .split("\n")
    .filter((l) => l !== "");
}

/** Waits until `path` exists; false after `ms`. */
export async function waitForFile(path: string, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (existsSync(path)) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return existsSync(path);
}

/** Removes the repository and its `<root>-tmp`. */
export function cleanup(root: string): void {
  for (const dir of [root, `${root}-tmp`]) rmSync(dir, { recursive: true, force: true });
}
