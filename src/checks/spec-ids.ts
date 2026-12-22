/** Criterion ids of a spec: every `- **AC-n:**` line, in order. */
export function specAcIds(specMd: string): string[] {
  const ids: string[] = [];
  for (const m of specMd.matchAll(/^\s*[-*]\s*\*\*(AC-\d+):\*\*/gm)) {
    const id = m[1];
    if (id !== undefined && !ids.includes(id)) ids.push(id);
  }
  return ids;
}
