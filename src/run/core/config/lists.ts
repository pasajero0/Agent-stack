/** Lists the driver core writes once: the deferrable limit kinds, the request sizes and the task brief limits. Imports nothing. */

/** The limit reasons where a plan task can be deferred (`d`) or replaced (`e`). */
export const DEFER_LIMITS = ["attempts", "blocked", "review-loop"] as const;
export type DeferLimit = (typeof DEFER_LIMITS)[number];

/** The size of a request, from the smallest. */
export const SIZES = ["task", "story", "epic"] as const;
export type Size = (typeof SIZES)[number];

/** The roles the driver calls Claude in. */
export const ROLES = ["clarify", "spec", "plan", "scout", "implement", "review"] as const;
export type Role = (typeof ROLES)[number];

/** The path of a run: `task` is one change, `story` is a feature (ADR 0015), `plan` is a story's planner alone (ADR 0016). */
export const RUN_MODES = ["task", "story", "plan"] as const;
export type Mode = (typeof RUN_MODES)[number];

// The enums of the role outputs: the JSON schemas, the types and the parser checks use these lists. The types come
// after the three lists, so the file does not repeat one list-and-type shape (the clone count).

/** The severities of a finding. */
export const SEVERITIES = ["critical", "warning", "suggestion"] as const;
/** The statuses of an implement output. */
export const IMPLEMENT_STATUSES = ["DONE", "BLOCKED", "TEST_CONFLICT"] as const;
/** The verdicts of a review on the spec. */
export const SPEC_VERDICTS = ["pass", "fail", "unclear"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type ImplementStatus = (typeof IMPLEMENT_STATUSES)[number];
export type SpecVerdict = (typeof SPEC_VERDICTS)[number];

/** The steps of the task cycle; their `next` carries a task id. */
export const TASK_STEPS = ["implement", "checks", "review", "related", "commit"] as const;
export type TaskStep = (typeof TASK_STEPS)[number];

/** The step names of `next` without a task id, and the task steps that carry one. */
export const STEP_KINDS = [
  "scout",
  "clarify",
  "gate:answers",
  "spec",
  "gate:spec-merge",
  "gate:spec-approve",
  "plan",
  "gate:plan-approve",
  "base-check",
  "gate:measure",
  "gate:accept",
  "gate:limit",
  ...TASK_STEPS,
] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** taskplan1 AC-7: a task brief names 1 to this many files. */
export const MAX_BRIEF_FILES = 20;

/** taskplan1 Contract: a task brief's goal is one line of 1 to this many characters. */
export const MAX_BRIEF_GOAL = 200;

/** taskplan1 Contract: the kinds of a task brief's new thing. */
export const NEW_THING_KINDS = ["limit-reason", "setting", "gate", "check", "role", "report", "type", "constant", "other"] as const;
export type NewThingKind = (typeof NEW_THING_KINDS)[number];

/** Defect 155: a new keep-awake hold runs this long before the leftover holds are stopped (a gap lets an idle machine sleep). */
export const AWAKE_OVERLAP_MS = 5000;
