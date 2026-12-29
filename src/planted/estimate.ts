/** The estimate of a planted measure: the numbers of the line the command prints before it starts. Pure. */

/** Guesses (answer A1), not limits: so no `gates.json` key. */
export const USD_PER_CALL = 0.5;
const MIN_PER_DEFECT_TESTS = 3;
const MIN_PER_CALL = 2;
/** Reviewer calls for each defect: one with the report, one without. */
const CALLS_PER_DEFECT = 2;

export interface Estimate {
  defects: number;
  bases: number;
  calls: number;
  usd: number;
  minutes: number;
}

/** The estimate for `defects` entries over `bases` bases. */
export function estimateOf(defects: number, bases: number): Estimate {
  const calls = defects * CALLS_PER_DEFECT;
  return { defects, bases, calls, usd: calls * USD_PER_CALL, minutes: defects * MIN_PER_DEFECT_TESTS + calls * MIN_PER_CALL };
}

/** `planted: 30 defects, 10 bases, 60 reviewer calls, about $30.00 and 210 min (limits $40, 240 min)`. */
export function estimateLine(e: Estimate, limits: { maxUsd: number; maxMin: number }): string {
  return `planted: ${e.defects} defects, ${e.bases} bases, ${e.calls} reviewer calls, about $${e.usd.toFixed(2)} and ${e.minutes} min (limits $${limits.maxUsd}, ${limits.maxMin} min)`;
}
