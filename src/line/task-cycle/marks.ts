/** Files that this task marked for deletion: a role cannot delete a file, so it marks one, and the answer lists it for the human. */
import { git } from "../../run/adapters/git/git.js";
import { markedFiles, markedLine, markReason, stillImported } from "../../run/adapters/env/deprecated.js";

/** The mark of a file at the base commit: its reason, or null when the file was absent or not marked there. */
function markAtBase(dir: string, base: string, path: string): string | null {
  const r = git(dir, ["show", `${base}:${path}`]);
  return r.ok ? markReason(r.stdout.slice(0, 512)) : null;
}

/** The one warning for the answer, or none: only the files marked since `base`; a mark that the base already had is not listed. */
export function markWarning(dir: string, base: string): string[] {
  const mine = markedFiles(dir).filter((m) => markAtBase(dir, base, m.path) === null);
  if (mine.length === 0) return [];
  const used = stillImported(dir, mine);
  const lines = mine.map((m) => {
    const by = used.get(m.path);
    return by === undefined ? markedLine(m) : `${markedLine(m)}; still imported by ${[...by].sort().join(", ")}`;
  });
  return [
    `this task marked files for deletion:\n${lines.join("\n")}\nA human runs: agent-stack clean-deprecated. It first shows all marked files of the project, not only these.`,
  ];
}
