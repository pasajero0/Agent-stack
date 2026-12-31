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

/** The refusal line of `--popup` outside Claude Code (answer A9). */
const POPUP_OUTSIDE = "--popup is for the operator chat of Claude Code; in your own terminal, run the same command without --popup and --rule-file";

/**
 * The check of a call with `--popup`: the yes came in the popup of Claude Code, so the operator chat is the one caller that passes.
 * Null for the operator chat (`CLAUDECODE` set, no run variable); else the line why not. `command` is what the human types without `--popup`.
 */
export function popupProblem(command: string, env: Record<string, string | undefined>): string | null {
  // A run variable beats CLAUDECODE: the caller is a run, not the operator chat; the line names that variable.
  const own = { ...env, CLAUDECODE: undefined };
  if (machineVariable(own) !== undefined) return ownTerminal(command, own);
  return machineVariable(env) === undefined ? POPUP_OUTSIDE : null;
}

/** The check of a command that needs a human: with `popup` the operator chat passes, else only a terminal of a human. Null when it passes; else the line why not. */
export function callerProblem(command: string, env: Record<string, string | undefined>, popup: boolean): string | null {
  if (popup) return popupProblem(command, env);
  return notAHuman(env) ? ownTerminal(command, env) : null;
}

/** The refusal line when the caller is no human: which variable is set, and what to do. `command` is what the human types. */
export function ownTerminal(command: string, env: Record<string, string | undefined>): string {
  return `${machineVariable(env) ?? "a variable of a run"} is set here: this shell belongs to a run or to Claude Code; open a new terminal of your own and run: ${command}`;
}
