/** The one check that a command is run by a human at a terminal: `accept` and `resume` share it. */

/** `env` is the environment of the caller: a command with the power of a human never runs from inside Claude Code. */
export function insideClaudeCode(env: Record<string, string | undefined>): boolean {
  return env.CLAUDECODE !== undefined && env.CLAUDECODE !== "";
}

/** The refusal line when the caller is Claude Code. `command` is what the human types. */
export const ownTerminal = (command: string): string => `run it in your own terminal: ${command}`;
