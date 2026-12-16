/** The words of the switchboard files that the rules check and task-cycle acts on. */

/** The stops task-cycle can raise. The program decides when it stops; the file holds no text of a stop. */
export const STOP_NAMES = ["attempts-used", "old-test", "blocked"] as const;

export type StopName = (typeof STOP_NAMES)[number];

/** What each stop means, in one short line: the diagram shows it. */
export const STOP_TEXTS: Record<StopName, string> = {
  "attempts-used": "all attempts are used, a step is still red",
  "old-test": "an old test contradicts the task, or a role changed it",
  blocked: "the task cannot go on",
};

/** What a role may write (`writes` of roles.json). An empty list means it only reads. */
export const WRITE_WORDS = ["code", "new-tests", "docs"] as const;

export type WriteWord = (typeof WRITE_WORDS)[number];

/** The same words by what they mean, so that the code of task-cycle names none of them as a text. */
export const WRITE = { code: "code", tests: "new-tests", docs: "docs" } as const satisfies Record<string, WriteWord>;

/** The one name in `run` that is not a command of gates.json: the command of the task. */
export const TASK_VERIFY = "task-verify";
