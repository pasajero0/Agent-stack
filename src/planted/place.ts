/** Pure helpers that place a text inside a file and inside a diff. No file, no git. */

/** How many times `find` is in `text`; overlapping places count. An empty `find` is in no place. */
export function countOf(text: string, find: string): number {
  if (find === "") return 0;
  let n = 0;
  for (let at = text.indexOf(find); at !== -1; at = text.indexOf(find, at + 1)) n++;
  return n;
}

/** The first and the last line (both from 1) of the first place of `find` in `text`; undefined when it is not there. */
export function lineSpan(text: string, find: string): { first: number; last: number } | undefined {
  if (find === "") return undefined;
  const at = text.indexOf(find);
  if (at === -1) return undefined;
  const lines = (s: string): number => s.split("\n").length - 1;
  const first = 1 + lines(text.slice(0, at));
  // A find that ends with a line break does not reach into the next line.
  const body = find.endsWith("\n") ? find.slice(0, -1) : find;
  return { first, last: first + lines(body) };
}

/** The line numbers (in the new file) that a `git diff -U0` adds. */
export function addedLines(diff: string): Set<number> {
  const added = new Set<number>();
  for (const line of diff.split(/\r?\n/)) {
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!m) continue;
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    for (let i = 0; i < count; i++) added.add(start + i);
  }
  return added;
}
