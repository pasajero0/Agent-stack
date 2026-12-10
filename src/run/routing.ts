/**
 * The routing block of `.claude/gates.json`: which model and effort a task runs on. The default values live in
 * `templates/claude/_routing.json` only — no route value is written in this file. The check is in
 * `src/shared/routing-check.ts`.
 */

import type { Complexity, Routing, Tier } from "./types.js";
import { COMPLEXITIES, MID, TIERS, parseRoute, show, type Route } from "../shared/routing-check.js";

export { COMPLEXITIES, TIERS, parseRoute, show };
export type { Complexity, Route, Routing, Tier };

/** The 9 cell names, `S·low` … `L·high`. */
export const CELLS: readonly string[] = TIERS.flatMap((t) => COMPLEXITIES.map((c) => `${t}${MID}${c}`));

/** One of the 9 cell names → its tier and complexity; null for anything else (effort1 AC-28). */
export function parseCell(value: unknown): { tier: Tier; complexity: Complexity } | null {
  for (const tier of TIERS) {
    for (const complexity of COMPLEXITIES) {
      if (value === `${tier}${MID}${complexity}`) return { tier, complexity };
    }
  }
  return null;
}
