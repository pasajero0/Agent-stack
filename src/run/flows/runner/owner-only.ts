/**
 * Owner-only paths in a task description (defect 151): a role cannot edit files under `.claude/` (only the Owner or
 * agent-stack update does), so a description that names one wastes an attempt. The finder is pure; the start prints.
 */

/** A `.claude/` path at a path start, in the characters a path has. */
const CLAUDE_PATH = /(?<![\w./-])\.claude\/[\w./-]+/g;

/** The distinct `.claude/` paths in `description`, in order, without `.claude/tmp/` ones and trailing punctuation. */
export function findOwnerOnlyPaths(description: string): string[] {
  const found: string[] = [];
  for (const m of description.matchAll(CLAUDE_PATH)) {
    const path = m[0].replace(/[.,;:]+$/, "");
    if (path === ".claude/" || path.startsWith(".claude/tmp/") || path === ".claude/tmp") continue;
    if (!found.includes(path)) found.push(path);
  }
  return found;
}

/** The warning line for one path. */
export function ownerOnlyWarning(path: string): string {
  return `warning: the description names ${path}; roles cannot edit files under .claude/ (only the Owner or agent-stack update does); drop that part or say it is read-only`;
}
