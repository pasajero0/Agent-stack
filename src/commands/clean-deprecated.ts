/**
 * `agent-stack clean-deprecated [--yes] [--message <header>]` (Q1): lists the files marked `@deprecated delete:`; with --yes removes them
 * in one commit `chore: remove deprecated files` whose body names each file and its reason, so `git revert` brings
 * them back. Refuses on a dirty tree and when a marked file is still imported. Only a human runs it.
 */
import { outOf } from "../utils/out-of.js";
import { commitPaths, dirtyPaths, git } from "../run/adapters/git/git.js";
import { markedFiles, markedLine, stillImported } from "../run/adapters/env/deprecated.js";

export interface CleanOptions {
  yes?: boolean;
  /** Replaces the commit header line; the body stays. */
  message?: string;
}

export interface CleanIo {
  projectDir?: string;
  out?: (line: string) => void;
}

const CLEAN_HEADER = "chore: remove deprecated files";

/** commitlint's body-max-line-length. */
const BODY_LINE_MAX = 100;
const INDENT = "  ";

/**
 * One body entry. The path is kept as is; only the reason is wrapped at spaces to lines of at most BODY_LINE_MAX,
 * and following lines are indented. A word that does not fit on a line of its own is cut with an ellipsis.
 */
function bodyEntry(path: string, reason: string): string {
  const room = BODY_LINE_MAX - INDENT.length;
  const cut = (word: string): string => (word.length > room ? `${word.slice(0, room - 1)}…` : word);
  const lines: string[] = [];
  let line = `- ${path}:`;
  for (const word of reason.split(/\s+/)) {
    if (line.length + 1 + word.length <= BODY_LINE_MAX) {
      line += ` ${word}`;
    } else {
      lines.push(line);
      line = `${INDENT}${cut(word)}`;
    }
  }
  return [...lines, line].join("\n");
}

export async function cleanDeprecatedCommand(options: CleanOptions, io: CleanIo = {}): Promise<0 | 1> {
  const dir = io.projectDir ?? process.cwd();
  const out = outOf(io);
  const marked = markedFiles(dir);
  if (marked.length === 0) {
    out("no file is marked for deletion");
    return 0;
  }
  for (const m of marked) out(markedLine(m));
  if (options.yes !== true) {
    out("nothing removed; run with --yes to remove these files in one commit");
    return 0;
  }
  const dirty = dirtyPaths(dir);
  if (dirty.length > 0) {
    out(`refused: the working tree is not clean (${dirty.join(", ")}); commit or stash first`);
    return 1;
  }
  const used = stillImported(dir, marked);
  if (used.size > 0) {
    for (const [file, by] of used) out(`refused: ${file} is still imported by ${by.join(", ")}`);
    return 1;
  }
  const paths = marked.map((m) => m.path);
  const rm = git(dir, ["rm", "-q", "--", ...paths.map((p) => `:(literal)${p}`)]);
  if (!rm.ok) {
    out(`refused: git rm failed: ${(rm.stderr || rm.stdout).trim()}`);
    return 1;
  }
  const body = marked.map((m) => bodyEntry(m.path, m.reason === "" ? "no reason given" : m.reason)).join("\n");
  const header = options.message !== undefined && options.message.trim() !== "" ? options.message.trim() : CLEAN_HEADER;
  const c = commitPaths(dir, paths, header, body);
  if (!c.ok) {
    git(dir, ["reset", "-q", "--", ...paths.map((p) => `:(literal)${p}`)]);
    git(dir, ["checkout", "-q", "--", ...paths.map((p) => `:(literal)${p}`)]);
    out(`refused: the commit failed (--message <header> sets the commit header):\n${c.output.trim()}`);
    return 1;
  }
  out(`removed ${paths.length} file(s) in one commit; git revert ${(c.sha ?? "").slice(0, 7)} brings them back`);
  return 0;
}

export async function cleanDeprecatedAction(options: CleanOptions): Promise<void> {
  process.exit(await cleanDeprecatedCommand(options));
}
