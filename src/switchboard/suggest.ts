/** The hint at the end of a message about a word that is not allowed: the nearest allowed word, or the list. */

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}

/** `did you mean "x"?` when an allowed word is at most 2 edits away (case ignored), else `allowed: a, b`. */
export function hint(word: string, allowed: readonly string[]): string {
  const w = word.toLowerCase();
  let best: string | undefined;
  let bestDistance = 3;
  for (const a of allowed) {
    const d = distance(w, a.toLowerCase());
    if (d < bestDistance) {
      best = a;
      bestDistance = d;
    }
  }
  return best !== undefined ? `did you mean "${best}"?` : `allowed: ${allowed.join(", ")}`;
}

/** The one example of the command, in every refusal of a start. */
export const START_EXAMPLE = 'for example: agent-stack start task "fix the sum"';

/** The refusal of a name that is no workflow: the hint when a name is close, the workflows of the switchboard (`names`, from the file `file`), and one example. Plain values, so that this file imports no type of the switchboard. */
export function unknownWorkflow(file: string, names: string[], name: string): string {
  const close = hint(name, names).startsWith("did you mean") ? `${hint(name, names)} ` : "";
  return `${file} has no workflow "${name}"; ${close}the workflows: ${names.join(", ")}; ${START_EXAMPLE}`;
}
