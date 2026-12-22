// One-entry rule (ADR 0019): a guarded function may be named only in the files listed here (today's callers and its home).
import fs from "node:fs";
import path from "node:path";
import { isCommentLine, TYPE_ONLY } from "./core.mjs";

export const ENTRY_RULE = "one entry";
/** The guarded functions, each `{ fn, allowed: [file] }`. No function of src/ is guarded now. */
export const ENTRY_GUARDS = [];

/** True when line i is a line of an open (many-line) import or export statement of the kind `type`, or a one-line one. */
function inTypeStatement(lines, i) {
  if (/^\s*(import|export)\b/.test(lines[i])) return TYPE_ONLY.test(lines[i]);
  for (let j = i - 1; j >= 0 && j > i - 200; j--) {
    if (/\bfrom\s*["']|;\s*$/.test(lines[j])) return false;
    if (/^\s*(import|export)\b/.test(lines[j])) return TYPE_ONLY.test(lines[j]);
  }
  return false;
}

/** The one-entry rule: a call or import of a guarded function from a file outside its allowed list. */
export function scanEntries(root, files) {
  const out = [];
  for (const g of ENTRY_GUARDS) {
    const word = new RegExp(`(^|[^A-Za-z0-9_$])${g.fn}([^A-Za-z0-9_$]|$)`);
    for (const file of files) {
      const allowed = g.allowed.includes(file);
      const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
      let names = false;
      lines.forEach((ln, i) => {
        const t = ln.trim();
        if (isCommentLine(t)) return;
        if (!word.test(ln) || inTypeStatement(lines, i)) return;
        names = true;
        if (!allowed) out.push({ rule: `${ENTRY_RULE}: ${g.fn}`, file, line: i + 1, import: t });
      });
      // The allowed lists only shrink: an allowed file that no longer names the function must leave the list.
      if (allowed && !names) {
        out.push({
          rule: `${ENTRY_RULE}: ${g.fn}`,
          file,
          line: 1,
          import: `allowed file no longer calls ${g.fn}: remove it from the list`,
        });
      }
    }
  }
  return out;
}
