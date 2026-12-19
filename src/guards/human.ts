/** The one check that a command is run by a human at a terminal: `accept` and `resume` share it. */

/** The variables that say a process is no human: Claude Code sets the first; a run of the runner gives the others to its role calls and its `run` steps. */
const MACHINE_VARIABLES = ["CLAUDECODE", "AGENT_STACK_OWNER", "AGENT_STACK_RUN"];

/**
 * `env` is the environment of the caller. A command with the power of a human never runs from inside Claude Code, and never from
 * code of a run (a test that a writer wrote can call `agent-stack accept`).
 */
export function notAHuman(env: Record<string, string | undefined>): boolean {
  return machineVariable(env) !== undefined;
}

const machineVariable = (env: Record<string, string | undefined>): string | undefined => MACHINE_VARIABLES.find((name) => env[name] !== undefined && env[name] !== "");

/** The refusal line when the caller is no human: which variable is set, and what to do. `command` is what the human types. */
export function ownTerminal(command: string, env: Record<string, string | undefined>): string {
  return `${machineVariable(env) ?? "a variable of a run"} is set here: this shell belongs to a run or to Claude Code; open a new terminal of your own and run: ${command}`;
}
