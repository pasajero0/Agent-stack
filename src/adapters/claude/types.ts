/**
 * The types of one Claude call: what it is given (`CallSpec`, `CallIo`, `CallScope`). How it ended (`CallOutcome`) is in core/types/types-call.ts.
 * Spec: docs/specs/v04/SPEC.md — "How Claude Code is invoked" and the result fields.
 */
import type { Wall } from "../process/wall.js";

/** The roles Claude is called in. */
export type Role = "clarify" | "spec" | "plan" | "scout" | "implement" | "review";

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
  /** Aborting kills the call's whole process group (on SIGINT/SIGTERM, AC-51). */
  signal?: AbortSignal;
  /** Called with one line per tool the role starts, while the call runs (AC-78). */
  onTool?: (line: string) => void;
  /** Q1: implement only: called with one warning line when the role makes the same tool call 5 times in a row. */
  onLoop?: (line: string) => void;
  /** Called once, right after the spawn, when the child has a pid (watch1: the engine starts the watch). */
  onSpawn?: (pid: number) => void;
  /** agent-stack runs inside an OS sandbox; unset = ask the OS (`insideOuterSandbox`). Tests set it. */
  outerSandbox?: boolean;
  /** The home folder that holds the token file; unset = the user's. Tests set it. */
  home?: string;
  /** The wall of the run: the call starts inside it, with its own config folder, login and environment (spec wall1). */
  wall?: Wall;
}

/** What a call may load besides the repo (AC-58): the project's MCP config, and the user CLAUDE.md to exclude. */
export interface CallScope {
  /** `--mcp-config`: the project's `.mcp.json`, or an empty server list. */
  mcpConfig: string;
  /** Absolute path of the user-level CLAUDE.md, passed in `claudeMdExcludes`. */
  userClaudeMd: string;
  /**
   * agent-stack runs inside an OS sandbox: the call's own sandbox is turned off, because macOS refuses a sandbox
   * inside a sandbox and every Bash command of the call would fail. The outer sandbox holds the call's processes.
   */
  outerSandbox?: boolean;
}
