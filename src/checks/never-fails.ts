/**
 * AC-65: what makes a verify unable to fail, with the name the error shows. Whole words only, so a test name
 * like `-t "true value"` is not one. Deterministic, no model.
 */
const NEVER_FAILS: readonly [RegExp, string][] = [
  [/\|\|\s*true\b/, "|| true"],
  [/\|\|\s*:(?=$|[\s;&|)])/, "|| :"],
  [/\|\|\s*echo\b/, "|| echo"],
  [/\|\|\s*exit\s+0\b/, "|| exit 0"],
  [/;\s*true\b/, "; true"],
  [/;\s*exit\s+0\b/, "; exit 0"],
  [/\bset\s+\+[A-Za-z]*e/, "set +e"],
  [/\bset\s+\+o\s+errexit\b/, "set +o errexit"],
  [/\|\s*tee\b/, "| tee"],
  [/\|\s*cat\b/, "| cat"],
  // After other lines only: a verify that is just `true` is a docs-only task's.
  [/\n\s*true\s*$/, "a last line true"],
  [/\n\s*exit\s+0\s*$/, "a last line exit 0"],
];

/** The pattern that keeps `verify` from failing, or null. */
export function neverFails(verify: string): string | null {
  return NEVER_FAILS.find(([re]) => re.test(verify))?.[1] ?? null;
}
