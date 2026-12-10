/**
 * Files marked for deletion (Q1): the first line (the second one after a `#!` line) starts with `@deprecated delete:`
 * and a reason. The implement role cannot delete a file, so it marks one; gate:accept lists the marked files and
 * `agent-stack clean-deprecated` removes them.
 */
import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { dirname, join, normalize, posix } from "node:path";
import { git } from "../git/git.js";

export interface Marked {
  path: string;
  reason: string;
}

/** An optional comment opener before the marker, so a source file can hold it as a comment. */
const MARK = /^(?:\/\/+|\/\*+|#+|<!--|\*)?\s*@deprecated delete:\s*(.*?)\s*(?:\*\/|-->)?\s*$/;

/**
 * The reason when the start of a file marks it for deletion, else null. The marker is on the first line; when that
 * line starts with `#!`, it is on the second one, because the `#!` line must stay first.
 */
export function markReason(head: string): string | null {
  const [first = "", second = ""] = head.replace(/^\uFEFF/, "").split(/\r?\n/, 2);
  const m = MARK.exec(first.startsWith("#!") ? second : first);
  return m === null ? null : (m[1] ?? "");
}

/** The first bytes of a file: enough for the lines that can hold the marker. */
function headOf(path: string): string | null {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    const buf = Buffer.alloc(512);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, n).toString("utf8");
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Every marked file of the working tree (tracked, and untracked but not ignored), sorted by path. */
export function markedFiles(dir: string): Marked[] {
  const r = git(dir, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  if (!r.ok) return [];
  const out: Marked[] = [];
  for (const p of new Set(r.stdout.split("\0").filter((s) => s !== ""))) {
    const head = headOf(join(dir, p));
    const reason = head === null ? null : markReason(head);
    if (reason !== null) out.push({ path: p, reason });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The card line of one marked file. */
export const markedLine = (m: Marked): string => `marked for deletion: ${m.path} — ${m.reason === "" ? "no reason given" : m.reason}`;

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const EXT = CODE;
const SPEC = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;

/** A path without its code extension, and without a trailing `/index`. */
function stem(p: string): string {
  return p.replace(EXT, "").replace(/\/index$/, "");
}

/**
 * The files that still import a marked file: `marked path → importer paths`. A marked file importing another marked
 * file does not count. Only relative specifiers are resolved; `.js` for a `.ts` file is the repo's style.
 */
export function stillImported(dir: string, marked: readonly Marked[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  if (marked.length === 0) return result;
  const gone = new Set(marked.map((m) => m.path));
  const byStem = new Map(marked.map((m) => [stem(m.path), m.path]));
  const r = git(dir, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  for (const p of r.stdout.split("\0")) {
    if (p === "" || gone.has(p) || !CODE.test(p)) continue;
    let text: string;
    try {
      text = readFileSync(join(dir, p), "utf8");
    } catch {
      continue;
    }
    for (const m of text.matchAll(SPEC)) {
      const spec = m[1] ?? "";
      if (!spec.startsWith(".")) continue;
      const target = posix.normalize(posix.join(dirname(p).split("\\").join("/"), spec));
      const hit = byStem.get(stem(normalize(target).split("\\").join("/")));
      if (hit === undefined) continue;
      const list = result.get(hit) ?? [];
      if (!list.includes(p)) list.push(p);
      result.set(hit, list);
    }
  }
  return result;
}

/** The accept card's lines: one per marked file of the tree, with the files that still import it. */
export function markedCardLines(dir: string): string[] {
  const marked = markedFiles(dir);
  const used = stillImported(dir, marked);
  return marked.map((m) => {
    const by = used.get(m.path);
    return by === undefined ? markedLine(m) : `${markedLine(m)}; still imported by ${[...by].sort().join(", ")}`;
  });
}
