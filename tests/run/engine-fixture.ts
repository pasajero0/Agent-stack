/** Shared setup for the v04 engine tests: a temp repo with the harness, the fake claude, gate input files. */
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deployHarness, git, patchGates, write } from "../hooks/fixture.js";
import type { EngineOptions } from "../../src/run/flows/runner/index.js";
import type { ProcessIo } from "../../src/run/adapters/process/leftovers.js";
import { listRuns, readRunStrict } from "../../src/run/core/run-file/store.js";
import type { RunFile } from "../../src/run/core/types/types.js";
import { makeFakeExecutable } from "../eval/helpers.js";

export const FAKE = fileURLToPath(new URL("../helpers/fake-claude.mjs", import.meta.url));
/** Above any pid_max: a lock with this pid belongs to a dead driver, so the run reads as interrupted. */
export const DEAD_PID = 4_999_999;

/** Call once per test file (beforeAll). */
export { makeFakeExecutable };

export type Json = Record<string, unknown>;

export const BRANCH = "task/fix-the-readme-line";
export const DESC = "Fix the README line";
export const lines = (n: number): string => Array.from({ length: n }, (_, i) => `line ${i}`).join("\n") + "\n";

export interface LoggedCall {
  argv: string[];
  env: { AGENT_STACK_RUN: string | null };
  /** The prompt, or its first and last 2000 chars when longer than 4000. */
  prompt: string;
}

/** One line of the fake's log, checked rather than cast. */
function isLoggedCall(v: unknown): v is LoggedCall {
  if (typeof v !== "object" || v === null || !("argv" in v) || !("env" in v) || !("prompt" in v)) return false;
  const { argv, env, prompt } = v;
  if (typeof prompt !== "string") return false;
  if (!Array.isArray(argv) || !argv.every((a) => typeof a === "string")) return false;
  if (typeof env !== "object" || env === null || !("AGENT_STACK_RUN" in env)) return false;
  return env.AGENT_STACK_RUN === null || typeof env.AGENT_STACK_RUN === "string";
}

function parseLogged(line: string): LoggedCall {
  const v: unknown = JSON.parse(line);
  if (!isLoggedCall(v)) throw new Error(`fake-claude log line has an unexpected shape: ${line}`);
  return v;
}

export interface Repo {
  dir: string;
  out: string[];
  /** Fake claude responses, consumed in order across invocations. */
  script: (responses: Json[]) => void;
  /** Engine options; `gate` lines become the AGENT_STACK_GATE_INPUT file of this invocation. */
  opts: (o?: { gate?: string[]; pid?: number; signal?: AbortSignal }) => EngineOptions;
  run: () => RunFile;
  logged: () => LoggedCall[];
}

let clock = 0;

/** A new fake process io each call: it shows nothing, kills nothing and passes the mark check. */
export const quietProcesses = (): ProcessIo => ({
  read: () => [],
  readAsync: async () => [],
  kill: () => undefined,
  markCheck: () => null,
});

/**
 * measure2 m10: green measurements for the engine tests. Their specs have no tests that name the criteria, so the
 * real `trace <stage>` of gate:measure would be red: here it is green, and `trace --terms` (the spec step, v04 AC-59)
 * runs the real script. `health` is a fast green script, so a test with a short checkTimeoutMin does not time out
 * on it; tests/hooks/health.test.ts tests the real one.
 */
function greenMeasurements(dir: string): void {
  const bin = join(dir, ".claude", "bin");
  renameSync(join(bin, "trace"), join(bin, "trace-real"));
  write(
    dir,
    ".claude/bin/trace",
    `#!/usr/bin/env bash\nif [ "\${1:-}" = "--terms" ]; then exec "$(dirname "$0")/trace-real" "$@"; fi\necho "trace \${1:-}: green (engine test fixture)"\nexit 0\n`
  );
  write(dir, ".claude/bin/health", `#!/usr/bin/env bash\necho "health: green (engine test fixture)"\nexit 0\n`);
  chmodSync(join(bin, "trace"), 0o755);
  chmodSync(join(bin, "health"), 0o755);
}

export function repo(gates: { test?: string; lint?: string; run?: Json; extra?: Json } = {}): Repo {
  const dir = deployHarness();
  greenMeasurements(dir);
  patchGates(dir, {
    commands: { test: gates.test ?? "true", lint: gates.lint ?? "" },
    ...(gates.run ? { run: gates.run } : {}),
    ...(gates.extra ?? {}),
  });
  write(dir, "README.md", "# demo\n");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "test");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "commit.gpgsign", "false");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: init");
  const scriptPath = join(dir, ".git", "fake-script.json");
  const logPath = join(dir, ".git", "fake-log.jsonl");
  const out: string[] = [];
  let gateNo = 0;
  return {
    dir,
    out,
    script: (responses) => writeFileSync(scriptPath, JSON.stringify(responses)),
    opts: (o = {}) => {
      const env: Record<string, string> = {
        AGENT_STACK_CLAUDE: FAKE,
        FAKE_CLAUDE_SCRIPT: scriptPath,
        FAKE_CLAUDE_LOG: logPath,
        FAKE_CLAUDE_DEFAULT_REVIEW: "1",
      };
      if (o.gate) {
        const file = join(dir, ".git", `gate-${gateNo++}.txt`);
        writeFileSync(file, o.gate.map((l) => `${l}\n`).join(""));
        env["AGENT_STACK_GATE_INPUT"] = file;
      }
      clock++;
      return {
        projectDir: dir,
        env,
        isTTY: false,
        pid: o.pid ?? DEAD_PID,
        now: new Date(2026, 10, 18, 12, Math.floor(clock / 60) % 60, clock % 60),
        out: (line: string) => out.push(line),
        processes: quietProcesses(),
        ...(o.signal ? { signal: o.signal } : {}),
      };
    },
    run: () => {
      const ids = listRuns(dir);
      return readRunStrict(dir, ids[ids.length - 1] ?? "");
    },
    logged: () =>
      existsSync(logPath)
        ? readFileSync(logPath, "utf8")
            .trim()
            .split("\n")
            .map(parseLogged)
        : [],
  };
}

/** Q1: like `repo`, but `run.reviewSkip` covers every path up to `smallReviewLines`, so a small diff skips the review. */
export function quickRepo(gates: { test?: string; lint?: string; run?: Json; extra?: Json } = {}): Repo {
  const smallReviewLines = typeof gates.run?.["smallReviewLines"] === "number" ? gates.run["smallReviewLines"] : 120;
  return repo({
    ...gates,
    run: { ...gates.run, smallReviewLines, reviewSkip: { paths: ["**"], maxLines: smallReviewLines } },
  });
}

export const impl = (o: {
  writes?: Record<string, string>;
  deletes?: string[];
  model?: "sonnet" | "opus";
  status?: "DONE" | "BLOCKED" | "TEST_CONFLICT";
  conflict?: { test: string; criterion: string; reason: string };
  exec?: string;
  subject?: string;
  report?: string;
  needs?: string[];
  testChanges?: { test: string; reason: string }[];
}): Json => ({
  expectRole: "implement",
  expectModel: o.model ?? "sonnet",
  ...(o.writes ? { writes: o.writes } : {}),
  ...(o.deletes ? { deletes: o.deletes } : {}),
  ...(o.exec ? { exec: o.exec } : {}),
  output: {
    status: o.status ?? "DONE",
    report: o.report ?? "changed the readme",
    commit: { type: "fix", subject: o.subject ?? "Fix the README line." },
    needsHumanDecision: o.needs ?? [],
    ...(o.conflict ? { conflict: o.conflict } : {}),
    ...(o.testChanges ? { testChanges: o.testChanges } : {}),
  },
});

/** A review response; `model` pins its `--model` (cycle1 AC-5: opus at both depths). */
export const review = (o: { quality?: "pass" | "fail"; verifyProves?: boolean; warning?: string; model?: "sonnet" | "opus" } = {}): Json => ({
  expectRole: "review",
  ...(o.model ? { expectModel: o.model } : {}),
  output: {
    spec: "pass",
    quality: o.quality ?? "pass",
    verifyProves: o.verifyProves ?? true,
    findings: o.warning ? [{ severity: "warning", text: o.warning }] : [],
  },
});

export const sh = (dir: string, ...args: string[]): string => git(dir, ...args).trim();
export const text = (r: Repo): string => r.out.join("\n");
