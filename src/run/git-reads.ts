/**
 * Reuse of read-only git answers inside one block of a step (defects 133, 134). It lives apart from `git.ts`, which is
 * near the 300-line limit (ADR 0012).
 */

/** The subcommands that change nothing a later read can see. */
const READS = new Set(["status", "rev-parse", "diff", "ls-files", "ls-tree", "cat-file", "merge-base", "show-ref", "for-each-ref", "log", "show", "rev-list"]);

/** `symbolic-ref` writes with two arguments, so only this form is a read. */
const CURRENT_BRANCH = "symbolic-ref --quiet --short HEAD";

/** The answers of the open block, or null outside one. */
let answers: Map<string, unknown> | null = null;

/**
 * Runs `read`; a read-only git call repeated inside it gets the first answer. The block must be synchronous, and must
 * not write a file git sees or run a program: only `git` calls are seen, and any one that is not a read drops the
 * answers. So a role call, a check and a gate prompt stay outside, and the driver asks git again after them.
 */
export function reusingReads<T>(read: () => T): T {
  if (answers !== null) return read();
  answers = new Map();
  try {
    return read();
  } finally {
    answers = null;
  }
}

/** The answer of `ask` for `git <args>` in `dir`; `plain` is a call with no input and no environment of its own. */
export function answered<T>(dir: string, args: string[], plain: boolean, ask: () => T): T {
  if (answers === null) return ask();
  if (!READS.has(args[0] ?? "") && args.join(" ") !== CURRENT_BRANCH) {
    answers.clear();
    return ask();
  }
  if (!plain) return ask();
  const key = JSON.stringify([dir, args]);
  if (!answers.has(key)) answers.set(key, ask());
  return answers.get(key) as T;
}
