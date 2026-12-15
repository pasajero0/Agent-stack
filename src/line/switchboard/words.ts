/** The words of the switchboard files that the rules check and task-cycle acts on. */

/** The stops task-cycle can raise. A pipeline may give a question only to these. */
export const STOP_NAMES = ["attempts-used", "old-test", "blocked"] as const;

export type StopName = (typeof STOP_NAMES)[number];

/** The one name in `run` that is not a command of gates.json: the command of the task. */
export const TASK_VERIFY = "task-verify";
