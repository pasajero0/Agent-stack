/** The words of the switchboard files that the rules check and the runner acts on. */

/** The stops the runner can raise. The program decides when it stops; the file holds no text of a stop. */
export const STOP_NAMES = ["attempts-used", "old-test", "blocked", "norms", "cost-limit"] as const;

export type StopName = (typeof STOP_NAMES)[number];

/** What each stop means, in one short line: the diagram shows it. */
export const STOP_TEXTS: Record<StopName, string> = {
  "attempts-used": "all attempts are used, a step is still red",
  "old-test": "an old test contradicts the task, or a role changed it",
  blocked: "the task cannot go on",
  norms: "a code norm is over its limit; a human decides",
  "cost-limit": "the money limit of the run is reached; a human adds money",
};

/** What a role may write (`writes` of roles.json). An empty list means it only reads. */
export const WRITE_WORDS = ["code", "new-tests", "docs"] as const;

export type WriteWord = (typeof WRITE_WORDS)[number];

/** The kind of each stop: an `error` is a failure of the work; a `question` waits for a decision of a human. */
export const STOP_KINDS: Record<StopName, "error" | "question"> = {
  "attempts-used": "error",
  blocked: "error",
  "cost-limit": "error",
  "old-test": "question",
  norms: "question",
};

/** The same words by what they mean, so that the code of the runner names none of them as a text. */
export const WRITE = { code: "code", tests: "new-tests", docs: "docs" } as const satisfies Record<string, WriteWord>;

/** The name in `run` for the command of the task; it is not a command of gates.json. */
export const TASK_VERIFY = "task-verify";

/** The built-in name in `run` that checks the plan a run wrote, in code, before the plan reviewer. */
export const PLAN_CHECK = "plan-check";

/** The built-in name in `run` that runs `.claude/bin/health` (the code norms of the files changed on the branch). Its red always stops for a human. */
export const NORMS = "norms";

/** The command that only writes files and checks nothing. */
export const GENERATE = "generate";

/** The built-in names that are no check of the code: they judge a plan, or measure norms, and prove no behaviour. */
const NOT_CHECKS: readonly string[] = [NORMS, PLAN_CHECK];

/** A command counts as a check when it is any other than `generate`, `norms` and `plan-check`. The one place that says it. */
export const isCheck = (name: string): boolean => name !== GENERATE && !NOT_CHECKS.includes(name);

/** The command that only lints: it is a check, but it can prove no behaviour. */
export const LINT = "lint";

/** A command that can prove behaviour: a check whose name is not `lint`. The one place that says it. */
export const canProve = (name: string): boolean => isCheck(name) && name !== LINT;

/** The built-in name in `run` that runs the hidden checks of a story on the result; only the end workflow of a story may have it. It is a check that can prove behaviour. */
export const HIDDEN = "hidden";

/** The role that writes the hidden checks from the accepted spec. */
export const ACCEPTANCE_WRITER = "acceptance-writer";

/** The name in `run` that shows the result of a story with the command of the Show line of its plan; only the end workflow may have it. */
export const EVIDENCE = "evidence";

/** The name of the record of `commands.build`, the command that builds the project before the real run of the step evidence. */
export const BUILD = "build";

/** The names in `run` that are not commands of gates.json: the runner itself runs them. */
const BUILT_IN_RUNS: readonly string[] = [TASK_VERIFY, PLAN_CHECK, NORMS, HIDDEN, EVIDENCE];

/** The step runs the hidden checks. */
export const runsHidden = (s: { run?: string[] | undefined }): boolean => (s.run ?? []).includes(HIDDEN);

/** The step runs evidence. */
export const runsEvidence = (s: { run?: string[] | undefined }): boolean => (s.run ?? []).includes(EVIDENCE);

export const isBuiltIn = (name: string): boolean => BUILT_IN_RUNS.includes(name);

/** What the notes of a review that does not block start with (`review <severity>: ...`, `review: ...`); a resume that answers a stop drops the ones from before the answer. */
export const REVIEW_NOTE = "review";
export const isReviewNote = (note: string): boolean => note.startsWith(`${REVIEW_NOTE} `) || note.startsWith(`${REVIEW_NOTE}:`);

/** `none` as the whole value of `Criteria:`: the task is for a document and has no criterion (a plain `docs` task of the plan). */
export const isNoCriteria = (value: string): boolean => /^`?none`?\.?$/i.test(value.trim());

/** The text of a task has a line `Criteria: none` (the field may be bold, in a list or in backticks, as the plan parser reads it). */
export const hasNoCriteriaLine = (text: string): boolean =>
  text.split("\n").some((l) => {
    const value = /^\s*(?:[-*]\s+)?[*`]*Criteria[*`]*\s*:[*`]*\s*(.*)$/.exec(l)?.[1];
    return value !== undefined && isNoCriteria(value);
  });

/** The commit step is the one with no role and no run: it commits what the steps before it made. The one place that says it. */
export const isCommitStep = (s: { role?: string; run?: string[] }): boolean => s.role === undefined && s.run === undefined;
