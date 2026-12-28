/** Groups items by a key, in the order the key is first met; each group keeps its first item and each run id once, in the order met. */
export function runsByKey<T>(items: Iterable<T>, keyOf: (item: T) => string, runOf: (item: T) => string): Array<{ item: T; runs: string[] }> {
  const groups = new Map<string, { item: T; runs: string[] }>();
  for (const item of items) {
    const key = keyOf(item);
    const g = groups.get(key) ?? { item, runs: [] };
    const run = runOf(item);
    if (!g.runs.includes(run)) g.runs.push(run);
    groups.set(key, g);
  }
  return [...groups.values()];
}
