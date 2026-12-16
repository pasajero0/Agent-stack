/** Is the guard of the switchboard in force? Read before the first step; it only reads. */
import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hookScript } from "../../shared/hook-script.js";
import { BOARD_DIR } from "../switchboard/index-file.js";

const SETTINGS = ".claude/settings.json";
const LOCAL = ".claude/settings.local.json";
const GUARD = ".claude/hooks/guard-file.sh";

/** A parsed settings file; null when the file is missing, cannot be read, or is not a JSON object. */
function readSettings(dir: string, rel: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(readFileSync(join(dir, rel), "utf8"));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const unreadable = (rel: string): string => `${rel} is missing or is not valid JSON`;

/** Does the matcher (a regex of Claude Code, matched on the whole tool name) cover the tool? An empty matcher and `*` cover all. */
function covers(matcher: unknown, tool: string): boolean {
  if (matcher === undefined || matcher === "" || matcher === "*") return true;
  if (typeof matcher !== "string") return false;
  try {
    return new RegExp(`^(?:${matcher})$`).test(tool);
  } catch {
    return false;
  }
}

/** A hook of type `command` that runs the guard as agent-stack writes it: the script of the project, and nothing before or after it. */
function isGuardCommand(hook: unknown): boolean {
  if (typeof hook !== "object" || hook === null) return false;
  const { type, command } = hook as { type?: unknown; command?: unknown };
  if (type !== "command" || typeof command !== "string") return false;
  // `hookScript` looks at the end; the start is looked at here, so a prefix such as `echo` does not count.
  return /^\s*"?\$\{?CLAUDE_PROJECT_DIR/.test(command) && hookScript(command) === "guard-file.sh";
}

/** The hook entries of `hooks.PreToolUse` that run the guard and cover both tools. */
function registered(settings: Record<string, unknown>): boolean {
  const hooks = settings["hooks"];
  const list = typeof hooks === "object" && hooks !== null ? (hooks as Record<string, unknown>)["PreToolUse"] : undefined;
  if (!Array.isArray(list)) return false;
  return list.some((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { matcher, hooks: commands } = entry as { matcher?: unknown; hooks?: unknown };
    const runs = Array.isArray(commands) && commands.some(isGuardCommand);
    return runs && covers(matcher, "Edit") && covers(matcher, "Write");
  });
}

/** What is wrong with the file of the guard; null when a human can run it and it knows the switchboard. */
function fileProblem(dir: string): string | null {
  const file = join(dir, GUARD);
  if (!existsSync(file)) return `${GUARD} does not exist`;
  try {
    accessSync(file, constants.X_OK);
  } catch {
    return `${GUARD} is not executable`;
  }
  // A project that was not updated has an older guard with no rule for the switchboard: it guards nothing here.
  try {
    if (!readFileSync(file, "utf8").includes(BOARD_DIR)) return `${GUARD} is an older version that does not know the switchboard; a human runs: agent-stack update`;
  } catch {
    return `${GUARD} cannot be read`;
  }
  return null;
}

/**
 * What is missing so that the guard of the switchboard works; null when it does.
 * Settings that cannot be read count as missing: to take the guard off is the right of the human, but the run must say so.
 */
export function guardProblem(dir: string): string | null {
  const settings = readSettings(dir, SETTINGS);
  if (settings === null) return unreadable(SETTINGS);
  // The personal file may be absent; one that exists but cannot be read may hide `disableAllHooks`.
  const local = existsSync(join(dir, LOCAL)) ? readSettings(dir, LOCAL) : {};
  if (local === null) return unreadable(LOCAL);
  for (const [rel, s] of [[SETTINGS, settings], [LOCAL, local]] as const) {
    if (s["disableAllHooks"] === true) return `disableAllHooks is true in ${rel}`;
  }
  if (!registered(settings)) return "guard-file.sh is not registered in hooks.PreToolUse for Edit and Write";
  return fileProblem(dir);
}

/** The first warning of an answer when the guard is off. */
export const guardWarning = (problem: string): string => `the guard of the switchboard is off (${problem}): this run has no guarantees`;
