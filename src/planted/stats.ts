/** The statistics of the table. Pure. */

/** The share k/n and its 95 % Wilson interval (z = 1.96). With n = 0 all three are 0. */
export function wilson(k: number, n: number): { share: number; low: number; high: number } {
  if (n <= 0) return { share: 0, low: 0, high: 0 };
  const z = 1.96;
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { share: p, low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

/** The exact two-sided McNemar p of the discordant counts b and c; 1 when b + c = 0. */
export function mcnemar(b: number, c: number): number {
  const n = b + c;
  if (n === 0) return 1;
  let term = 2 ** -n; // C(n, 0) / 2^n
  let sum = 0;
  for (let i = 0; i <= Math.min(b, c); i++) {
    sum += term;
    term = (term * (n - i)) / (i + 1);
  }
  return Math.min(1, 2 * sum);
}
