/**
 * The arguments of one Claude call: the scope, the child's env, and the argv (without the binary).
 * Spec: docs/specs/v04/SPEC.md — "How Claude Code is invoked", AC-2, AC-4, AC-58.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { testFileEntries, testFileLines } from "../test-permissions.js";
import type { Role } from "../types.js";
import type { CallCommands, CallScope, CallSpec } from "./types.js";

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

/**
 * Q1: the role's Bash goes back to the project folder after each command. A `cd` that stayed in a run folder made
 * Claude Code leave an empty `.claude/` there (`runs/.claude`, `runs/<id>/calls/.claude`).
 */
export const BASH_STAYS_IN_PROJECT: Readonly<Record<string, string>> = { CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: "1" };

const ROLE_TOOLS: Record<Role, { tools: string; mode: "default" | "acceptEdits" }> = {
  clarify: { tools: "Read,Glob,Grep", mode: "default" },
  spec: { tools: "Read,Glob,Grep,Write,Edit,Agent", mode: "acceptEdits" },
  // The driver writes subtasks.json from the output (AC-12): Claude Code guards `.claude/` even under acceptEdits.
  // Skill: a role can call a skill installed in the project's `.claude/skills` (ADR 0019 section 4).
  plan: { tools: "Read,Glob,Grep,Skill", mode: "default" },
  scout: { tools: "Read,Glob,Grep", mode: "default" },
  implement: { tools: "Read,Glob,Grep,Edit,Write,Bash,Skill", mode: "acceptEdits" },
  review: { tools: "Read,Glob,Grep,Skill", mode: "default" },
};

/** implement's `--allowedTools` after the test-file entries: lint prefix, read-only git, verify verbatim; Q1: no test command. */
function implementAllowed(c: CallCommands): string[] {
  const lintPrefix = c.lint.split("{file}")[0]?.trim() ?? "";
  const verify = c.verify.trim();
  const out: string[] = [];
  if (lintPrefix) out.push(`Bash(${lintPrefix}:*)`);
  out.push("Bash(git status:*)", "Bash(git diff:*)", "Bash(git log:*)", "Bash(git show:*)");
  if (verify) out.push(`Bash(${verify})`);
  return out;
}

/** implement's allowed shell commands in words, from the same list as its `--allowedTools` (AC-4). */
export function allowedCommandLines(c: CallCommands): string[] {
  const prefixes: string[] = [];
  const exact: string[] = [];
  for (const e of implementAllowed(c)) {
    const inner = e.slice("Bash(".length, -1);
    if (inner.endsWith(":*")) prefixes.push(inner.slice(0, -2));
    else exact.push(inner);
  }
  const git = prefixes.filter((p) => p.startsWith("git "));
  return [
    ...testFileLines(c),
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
    args.push("--allowedTools", ...testFileEntries(spec.commands), ...implementAllowed(spec.commands));
  }
  return args;
}
