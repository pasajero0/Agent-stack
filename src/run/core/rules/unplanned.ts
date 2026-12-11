/**
 * The unplanned files of a task diff. Spec: docs/specs/taskplan1/SPEC.md, AC-11, AC-12, AC-16. Pure: no git, no fs.
 */

const stripDot = (p: string): string => p.replace(/^\.\//, "");

/**
 * The added paths that the brief's `files` does not name, sorted, with a leading `./` removed. `changedBriefFile` is
 * the brief file's path when the diff changes or deletes it (AC-16), else null; that path is unplanned too.
 */
export function unplannedFiles(added: readonly string[], brief: { files: readonly string[] }, changedBriefFile: string | null): string[] {
  const named = new Set(brief.files.map(stripDot));
  const out = new Set(added.map(stripDot).filter((p) => p !== "" && !named.has(p)));
  if (changedBriefFile !== null) out.add(stripDot(changedBriefFile));
  return [...out].sort();
}
