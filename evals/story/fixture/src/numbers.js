// Small helpers for lists of numbers.

/** The sum of the numbers of a list; 0 for an empty list. */
export function sum(list) {
  return list.reduce((total, n) => total + n, 0);
}
