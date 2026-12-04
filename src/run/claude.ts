/**
 * Starting Claude Code for one role and classifying how the call ended.
 * Spec: docs/specs/v04/SPEC.md — "How Claude Code is invoked", "Result fields the driver reads", AC-2, AC-35..38, AC-58.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { execa } from "execa";
import { lineSplitter, toolLines } from "./engine/progress.js";
import { insideOuterSandbox, NO_TOKEN_MESSAGE, outerSandboxEnv } from "./outer-sandbox.js";
import { trackGroup } from "./process-group.js";
import type { Role } from "./types.js";

export type Model = "opus" | "sonnet" | "haiku";

/** implement's commands: its `--allowedTools` entries are built from them. */
export interface CallCommands {
  test: string;
  lint: string;
  verify: string;
  /** Optional prefix that runs the test files given after it. */
  testFile?: string;
  /** Q1: the test globs (`gates.json → testGlobs`); `testFile` is allowed only with a path that matches one. */
  testGlobs?: string[];
}

interface CallSpecBase {
  model: Model;
  maxTurns: number;
  /** The role's JSON schema, passed as `--json-schema`. */
  schema: Record<string, unknown>;
  /** Dollars left; set only with a `usd` fuse, otherwise null. */
  budgetUsd: number | null;
}

/**
 * Keyed on role: `commands` is required for implement and absent for every other role; `effort` (`--effort`,
 * right after `--model`) goes only with implement and scout.
 */
export type CallSpec =
  | (CallSpecBase & { role: "implement"; commands: CallCommands; effort?: string })
  | (CallSpecBase & { role: "scout"; commands?: never; effort?: string })
  | (CallSpecBase & { role: Exclude<Role, "implement" | "scout">; commands?: never; effort?: never });

export interface CallIo {
  cwd: string;
  /** Sent on stdin; never written to disk. */
  prompt: string;
  /** Exported to the child as `AGENT_STACK_RUN`. */
  runId: string;
  /** Exported to the child as `AGENT_STACK_OWNER`: the run mark (`ownerValue`, stop1 AC-1). */
  owner: string;
  /** The run's `calls/` folder. */
  callsDir: string;
  /** Number of this call in the run; names `calls/<n>-<role>.json`. */
  callNo: number;
  timeoutMs: number;
  /**
   * Q1: stop the call when its stdout was silent this long and no Bash tool it started is open; the outcome is
   * `quiet`. Unset = no silence limit.
   */
  quietMs?: number;
  /** Extra environment; also the source of `AGENT_STACK_CLAUDE` (falls back to process.env). */
  env?: Record<string, string>;
  /** Checks `structured_output`; returns an error message or null. */
  validate?: (value: unknown) => string | null;
  /** Aborting kills the call's whole process group (SIGINT/SIGTERM in the driver, AC-51). */
  signal?: AbortSignal;
  /** Called with one line per tool the role starts, while the call runs (AC-78). */
  onTool?: (line: string) => void;
  /** Called once, right after the spawn, when the child has a pid (watch1: the engine starts the watch). */
  onSpawn?: (pid: number) => void;
  /** The driver runs inside an OS sandbox; unset = ask the OS (`insideOuterSandbox`). Tests set it. */
  outerSandbox?: boolean;
  /** The home folder that holds the token file; unset = the user's. Tests set it. */
  home?: string;
}

/** What a call may load besides the repo (AC-58): the project's MCP config, and the user CLAUDE.md to exclude. */
export interface CallScope {
  /** `--mcp-config`: the project's `.mcp.json`, or an empty server list. */
  mcpConfig: string;
  /** Absolute path of the user-level CLAUDE.md, passed in `claudeMdExcludes`. */
  userClaudeMd: string;
  /**
   * The driver runs inside an OS sandbox: the call's own sandbox is turned off, because macOS refuses a sandbox
   * inside a sandbox and every Bash command of the call would fail. The outer sandbox holds the call's processes.
   */
  outerSandbox?: boolean;
}

const NO_MCP = '{"mcpServers":{}}';

/** `configDir` is `$CLAUDE_CONFIG_DIR`: Claude Code keeps the user's CLAUDE.md there when it is set (AC-58). */
export function callScope(projectDir: string, home: string, configDir?: string): CallScope {
  const mcp = join(projectDir, ".mcp.json");
  const userDir = configDir ? configDir : join(home, ".claude");
  return { mcpConfig: existsSync(mcp) ? mcp : NO_MCP, userClaudeMd: join(userDir, "CLAUDE.md") };
}

/**
 * The child's env (AC-58): the account's claude.ai connectors (about 150k tokens a turn), auto-memory and the
 * git status snapshot (the user's name) are off.
 */
export const PROJECT_ONLY_ENV: Readonly<Record<string, string>> = {
  ENABLE_CLAUDEAI_MCP_SERVERS: "false",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: "1",
};

export type CallOutcome =
  // costUsd is null when the cost is unknown: a killed call, or a result without total_cost_usd (AC-62).
  | { kind: "ok"; output: unknown; costUsd: number | null; denials: string[]; turns: number }
  // Q1: `network` is set when the call failed to reach the API (network or proxy); the engine waits and calls again.
  | { kind: "infra"; message: string; costUsd: number | null; network?: true }
  // Q1: the call printed nothing for `seconds` with no Bash tool open and was stopped.
  | { kind: "quiet"; message: string; costUsd: number | null; turns: number; seconds: number }
  | {
      kind: "turns" | "exec-error" | "timeout" | "aborted" | "budget" | "schema";
      message: string;
      costUsd: number | null;
      turns: number;
    };

const ROLE_TOOLS: Record<Role, { tools: string; mode: "default" | "acceptEdits" }> = {
  clarify: { tools: "Read,Glob,Grep", mode: "default" },
  spec: { tools: "Read,Glob,Grep,Write,Edit,Agent", mode: "acceptEdits" },
  // The driver writes tasks.json from the output (AC-12): Claude Code guards `.claude/` even under acceptEdits.
  plan: { tools: "Read,Glob,Grep", mode: "default" },
  scout: { tools: "Read,Glob,Grep", mode: "default" },
  implement: { tools: "Read,Glob,Grep,Edit,Write,Bash", mode: "acceptEdits" },
  review: { tools: "Read,Glob,Grep", mode: "default" },
};

/**
 * Q1: the patterns a test file argument may match: each test glob, with `.*` added when its last part has no
 * extension (`tests/*` becomes `tests/*.*`), so a folder such as `tests/run` never matches.
 */
function testFilePatterns(globs: string[] | undefined): string[] {
  const out = (globs ?? [])
    .map((g) => g.trim())
    .filter((g) => g !== "")
    .map((g) => (g.endsWith("*") && !(g.split("/").pop() ?? "").includes(".") ? `${g}.*` : g));
  return [...new Set(out)];
}

/** Q1: implement's `--allowedTools` entries for `commands.testFile`: one per test glob, none without globs. */
function testFileEntries(c: CallCommands): string[] {
  const testFile = c.testFile?.trim() ?? "";
  if (!testFile) return [];
  return testFilePatterns(c.testGlobs).map((p) => `Bash(${testFile} ${p})`);
}

/**
 * implement's `--allowedTools`: the test-file command for test file paths only, lint prefix, read-only git, the
 * task's verify verbatim; empty ones left out. Q1: the full test command is not offered.
 */
function implementAllowed(c: CallCommands): string[] {
  const lintPrefix = c.lint.split("{file}")[0]?.trim() ?? "";
  const verify = c.verify.trim();
  const out: string[] = [...testFileEntries(c)];
  if (lintPrefix) out.push(`Bash(${lintPrefix}:*)`);
  out.push("Bash(git status:*)", "Bash(git diff:*)", "Bash(git log:*)", "Bash(git show:*)");
  if (verify) out.push(`Bash(${verify})`);
  return out;
}

/** implement's allowed shell commands in words, from the same list as its `--allowedTools` (AC-4). */
export function allowedCommandLines(c: CallCommands): string[] {
  const prefixes: string[] = [];
  const exact: string[] = [];
  const testFile = c.testFile?.trim() ?? "";
  const files = testFileEntries(c);
  for (const e of implementAllowed(c)) {
    if (files.includes(e)) continue;
    const inner = e.slice("Bash(".length, -1);
    if (inner.endsWith(":*")) prefixes.push(inner.slice(0, -2));
    else exact.push(inner);
  }
  const git = prefixes.filter((p) => p.startsWith("git "));
  return [
    ...(files.length > 0 ? [`- \`${testFile} <file>\` (only test files: ${testFilePatterns(c.testGlobs).map((p) => `\`${p}\``).join(", ")})`] : []),
    ...prefixes.filter((p) => !p.startsWith("git ")).map((p) => `- \`${p}\` (any arguments)`),
    ...(git.length > 0 ? [`- ${git.map((g) => `\`${g}\``).join(", ")} (any arguments)`] : []),
    ...exact.map((x) => `- \`${x}\` (exactly)`),
  ];
}

/**
 * The argv (without the binary) for one call. Never `--bare`, a bypass mode or `disableAllHooks` (AC-2); only
 * the project's MCP servers, settings and CLAUDE.md (AC-58).
 */
export function buildArgs(spec: CallSpec, scope: CallScope): string[] {
  const { tools, mode } = ROLE_TOOLS[spec.role];
  const args = [
    "-p",
    "--output-format",
    "stream-json",
    // stream-json under -p needs --verbose; the events show what the role does while it runs (AC-78).
    "--verbose",
    "--max-turns",
    String(spec.maxTurns),
    "--model",
    spec.model,
    ...((spec.role === "implement" || spec.role === "scout") && spec.effort !== undefined ? ["--effort", spec.effort] : []),
    "--json-schema",
    JSON.stringify(spec.schema),
    "--tools",
    tools,
    "--permission-mode",
    mode,
    "--strict-mcp-config",
    "--mcp-config",
    scope.mcpConfig,
    "--setting-sources",
    "project,local",
    "--settings",
    JSON.stringify({
      claudeMdExcludes: [scope.userClaudeMd],
      ...(scope.outerSandbox === true ? { sandbox: { enabled: false } } : {}),
    }),
  ];
  if (spec.budgetUsd !== null) args.push("--max-budget-usd", String(spec.budgetUsd));
  if (spec.role === "implement") {
    // Variadic flag, one argv element per entry (entries hold spaces); kept last so nothing follows its values.
    args.push("--allowedTools", ...implementAllowed(spec.commands));
  }
  return args;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Q1: keeps `open` as the ids of the Bash tools the role started that have no `tool_result` yet. A `tool_use`
 * of an assistant event opens one; a `tool_result` of a user event closes it.
 */
export function trackBash(event: unknown, open: Set<string>): void {
  if (!isRecord(event)) return;
  const msg = event["message"];
  const content = isRecord(msg) ? msg["content"] : undefined;
  if (!Array.isArray(content)) return;
  for (const c of content) {
    if (!isRecord(c)) continue;
    if (event["type"] === "assistant" && c["type"] === "tool_use" && c["name"] === "Bash" && typeof c["id"] === "string") {
      open.add(c["id"]);
    } else if (event["type"] === "user" && c["type"] === "tool_result" && typeof c["tool_use_id"] === "string") {
      open.delete(c["tool_use_id"]);
    }
  }
}

/** The last event of type `result` in the stream; a line that is not JSON is skipped (AC-78). */
export function parseResult(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const text = (lines[i] ?? "").trim();
    if (!text) continue;
    try {
      const v: unknown = JSON.parse(text);
      if (isRecord(v) && v["type"] === "result") return v;
    } catch {
      // not JSON: skip
    }
  }
  return null;
}

/** The longest denial line, with its "permission denied: " prefix (AC-32). */
export const DENIAL_MAX = 120;
const PREFIX = "permission denied: ";

/** One short line per denial, prefix included: the tool and its file path or command, never the whole input (AC-32). */
export function denialLine(d: unknown): string {
  let text: string;
  if (typeof d === "string") text = d;
  else if (isRecord(d)) {
    const name = typeof d["tool_name"] === "string" ? d["tool_name"] : "tool";
    const input = isRecord(d["tool_input"]) ? d["tool_input"] : {};
    const target = [input["file_path"], input["command"], input["path"], input["pattern"]].find((v) => typeof v === "string");
    text = `${name} ${typeof target === "string" ? target : JSON.stringify(input)}`;
  } else text = JSON.stringify(d);
  const line = text.replace(/\s+/g, " ").trim();
  const room = DENIAL_MAX - PREFIX.length;
  return PREFIX + (line.length <= room ? line : `${line.slice(0, room - 1)}…`);
}

const CONNECTION_WORDS =
  /connect|proxy|ERR_PROXY_TUNNEL|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network/i;

/** Q1: the result text of a call that could not reach the API: `API Error:` and a word of a connection failure. */
export function isNetworkFailure(text: string): boolean {
  return text.startsWith("API Error:") && CONNECTION_WORDS.test(text);
}

/** Classifies a parsed result by `subtype`, `is_error` and `num_turns`. */
export function classify(result: Record<string, unknown>, validate?: (v: unknown) => string | null): CallOutcome {
  const num = (k: string): number => {
    const v = result[k];
    return typeof v === "number" && Number.isFinite(v) ? v : 0;
  };
  const turns = num("num_turns");
  const rawCost = result["total_cost_usd"];
  const costUsd = typeof rawCost === "number" && Number.isFinite(rawCost) && rawCost >= 0 ? rawCost : null;
  const subtype = typeof result["subtype"] === "string" ? result["subtype"] : "";
  const isError = result["is_error"] === true;

  if (subtype === "error_max_budget_usd") return { kind: "budget", message: "the dollar fuse was reached", costUsd, turns };
  const resultText = typeof result["result"] === "string" ? result["result"] : "";
  if (isError && turns <= 1 && isNetworkFailure(resultText)) {
    return { kind: "infra", message: resultText, costUsd, network: true };
  }
  if (isError && turns === 0) {
    const detail = typeof result["result"] === "string" ? `: ${result["result"]}` : "";
    return { kind: "infra", message: `claude failed before its first turn (${subtype || "no subtype"})${detail}`, costUsd };
  }
  switch (subtype) {
    case "error_max_turns":
      return { kind: "turns", message: `stopped at max turns (${turns})`, costUsd, turns };
    case "error_during_execution":
      return { kind: "exec-error", message: `error during execution after ${turns} turns`, costUsd, turns };
    case "error_max_structured_output_retries":
      return { kind: "schema", message: "output did not match the schema after retries", costUsd, turns };
    case "success": {
      if (isError) return { kind: "exec-error", message: `is_error after ${turns} turns`, costUsd, turns };
      const output = result["structured_output"];
      if (output === undefined || output === null) {
        return { kind: "schema", message: "no structured_output in the result", costUsd, turns };
      }
      const err = validate ? validate(output) : null;
      if (err !== null) return { kind: "schema", message: `structured_output does not match: ${err}`, costUsd, turns };
      const raw = result["permission_denials"];
      const denials = Array.isArray(raw) ? raw.map(denialLine) : [];
      return { kind: "ok", output, costUsd, denials, turns };
    }
    default:
      return { kind: "infra", message: `unknown result subtype "${subtype}"`, costUsd };
  }
}

/**
 * Runs one Claude call: prompt on stdin, `AGENT_STACK_RUN` and `AGENT_STACK_OWNER` set; records `calls/<n>-<role>.json`.
 * The child runs detached in its own process group. After `timeoutMs`, or when `io.signal` aborts, the
 * whole group is killed, so tools the call started (test runners, servers) die with it. When the call ends in
 * any way, what is left of the group is killed too (defect 49); a process that left the group (its own
 * session, such as a daemon or a tool that calls setsid) is not reached.
 */
export async function callClaude(spec: CallSpec, io: CallIo): Promise<CallOutcome> {
  const bin = io.env?.["AGENT_STACK_CLAUDE"] ?? process.env["AGENT_STACK_CLAUDE"] ?? "claude";
  const configDir = io.env?.["CLAUDE_CONFIG_DIR"] ?? process.env["CLAUDE_CONFIG_DIR"];
  const merged = { ...process.env, ...io.env };
  const outerSandbox = io.outerSandbox ?? insideOuterSandbox(merged);
  const home = io.home ?? homedir();
  const tokenEnv = outerSandbox ? outerSandboxEnv(merged, home) : {};
  if (tokenEnv === null) return { kind: "infra", message: NO_TOKEN_MESSAGE, costUsd: null };
  const args = buildArgs(spec, { ...callScope(io.cwd, home, configDir), ...(outerSandbox ? { outerSandbox } : {}) });
  const sub = execa(bin, args, {
    cwd: io.cwd,
    input: io.prompt,
    env: { ...io.env, ...tokenEnv, ...PROJECT_ONLY_ENV, AGENT_STACK_RUN: io.runId, AGENT_STACK_OWNER: io.owner },
    detached: true,
    reject: false,
    stripFinalNewline: false,
  });
  if (sub.pid !== undefined) io.onSpawn?.(sub.pid);
  // Q1: when the last stdout data came, and the Bash tools the role started that have no result yet.
  let lastOutAt = Date.now();
  const openBash = new Set<string>();
  const lines = lineSplitter();
  const decoder = new TextDecoder();
  const show = (line: string): void => {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      return; // not JSON: skip
    }
    trackBash(event, openBash);
    // AC-78: one line per tool the role starts, while it runs.
    if (io.onTool) for (const l of toolLines(event)) io.onTool(l);
  };
  sub.stdout?.on("data", (chunk: Buffer) => {
    lastOutAt = Date.now();
    for (const line of lines.push(decoder.decode(chunk, { stream: true }))) show(line);
  });
  const group = trackGroup(sub.pid);
  let stopped: "timeout" | "aborted" | "quiet" | null = null;
  let quietSec = 0;
  const stop = (why: "timeout" | "aborted" | "quiet"): void => {
    stopped ??= why;
    group.kill(() => sub.kill("SIGKILL"));
  };
  // Q1: a long Bash command is never a silence; only a quiet call with no Bash tool open is stopped.
  const quietMs = io.quietMs !== undefined && Number.isFinite(io.quietMs) && io.quietMs > 0 ? io.quietMs : undefined;
  const quietTimer =
    quietMs === undefined
      ? undefined
      : setInterval(() => {
          const quiet = Date.now() - lastOutAt;
          if (stopped !== null || openBash.size > 0 || quiet < quietMs) return;
          quietSec = Math.round(quiet / 1000);
          stop("quiet");
        }, Math.min(1000, Math.max(20, Math.floor(quietMs / 5))));
  // Defect 49: once claude has ended, kill what is left of its group, once (also so a leftover holding the pipes
  // does not keep `await sub` waiting).
  sub.nodeChildProcess.on("exit", group.end);
  const timer = setTimeout(() => stop("timeout"), io.timeoutMs);
  const onAbort = (): void => stop("aborted");
  if (io.signal?.aborted) onAbort();
  else io.signal?.addEventListener("abort", onAbort, { once: true });
  let proc: Awaited<typeof sub>;
  try {
    proc = await sub;
  } finally {
    group.end();
    clearTimeout(timer);
    if (quietTimer !== undefined) clearInterval(quietTimer);
    io.signal?.removeEventListener("abort", onAbort);
  }
  const stdout = typeof proc.stdout === "string" ? proc.stdout : "";
  const result = parseResult(stdout);
  const exitCode = typeof proc.exitCode === "number" ? proc.exitCode : null;

  mkdirSync(io.callsDir, { recursive: true });
  writeFileSync(
    join(io.callsDir, `${io.callNo}-${spec.role}.json`),
    JSON.stringify({ argv: [bin, ...args], exitCode, result: result ?? stdout }, null, 2) + "\n"
  );

  if (stopped !== null) {
    const turns = result && typeof result["num_turns"] === "number" ? result["num_turns"] : 0;
    if (stopped === "quiet") {
      return { kind: "quiet", message: `killed after ${quietSec} s of silence`, costUsd: null, turns, seconds: quietSec };
    }
    const message = stopped === "timeout" ? `killed after ${io.timeoutMs} ms` : "killed: the run was interrupted";
    return { kind: stopped, message, costUsd: null, turns };
  }
  if (!result) {
    const stderr = typeof proc.stderr === "string" ? proc.stderr.trim() : "";
    const why = proc.failed && exitCode === null ? proc.shortMessage : `exit ${exitCode ?? "none"}`;
    return { kind: "infra", message: `claude returned no result JSON (${why})${stderr ? `: ${stderr}` : ""}`, costUsd: null };
  }
  return classify(result, io.validate);
}
