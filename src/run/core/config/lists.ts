/** Lists the driver core writes once: the deferrable limit kinds, the request sizes and the task brief limits. Imports nothing. */

/** The limit reasons where a plan task can be deferred (`d`) or replaced (`e`). */
export const DEFER_LIMITS = ["attempts", "blocked", "review-loop"] as const;
export type DeferLimit = (typeof DEFER_LIMITS)[number];

/** The size of a request, from the smallest. */
export const SIZES = ["task", "story", "epic"] as const;
export type Size = (typeof SIZES)[number];

/** taskplan1 AC-7: a task brief names 1 to this many files. */
export const MAX_BRIEF_FILES = 20;

/** taskplan1 Contract: a task brief's goal is one line of 1 to this many characters. */
export const MAX_BRIEF_GOAL = 200;

/** taskplan1 Contract: the kinds of a task brief's new thing. */
export const NEW_THING_KINDS = ["limit-reason", "setting", "gate", "check", "role", "report", "type", "constant", "other"] as const;
export type NewThingKind = (typeof NEW_THING_KINDS)[number];
