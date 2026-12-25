/** Money in whole units of $0.0001, so that a sum and a comparison never meet a float error. */

const UNITS_PER_DOLLAR = 10_000;

/** Units in one cent. */
export const UNITS_PER_CENT = 100;

/** The least remainder, in units ($0.01), that starts a role call. */
export const LEAST_LEFT_UNITS = 100;

/** Whole units from dollars, rounded to the nearest unit. */
export const unitsOf = (usd: number): number => Math.round(usd * UNITS_PER_DOLLAR);

/** Dollars text with 2 decimals, rounded to the nearest cent: `$5.12`. */
export const dollarsText = (units: number): string => `$${(Math.round(units / 100) / 100).toFixed(2)}`;

/** Dollars with at most 4 decimals, as a number, for `--max-budget-usd`. */
export const dollarsOf = (units: number): number => Number((units / UNITS_PER_DOLLAR).toFixed(4));
