/** Lists the driver core writes once: the deferrable limit kinds and the request sizes. Imports nothing. */

/** The limit reasons where a plan task can be deferred (`d`) or replaced (`e`). */
export const DEFER_LIMITS = ["attempts", "blocked", "review-loop"] as const;
export type DeferLimit = (typeof DEFER_LIMITS)[number];

/** The size of a request, from the smallest. */
export const SIZES = ["task", "story", "epic"] as const;
export type Size = (typeof SIZES)[number];
