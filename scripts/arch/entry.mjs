// One-entry rule (ADR 0019): a guarded function may be named only in the files listed here (today's callers and its home).
import fs from "node:fs";
import path from "node:path";
import { isCommentLine, TYPE_ONLY } from "./core.mjs";

export const ENTRY_RULE = "one entry";
export const ENTRY_GUARDS = [
  {
    fn: "driverCheck",
    allowed: [
      "src/run/engine/driver-check.ts",
      "src/run/engine/steps-common.ts",
      "src/run/engine/steps-spec.ts",
      "src/run/engine/cycle/checks.ts",
      "src/run/engine/cycle/implement.ts",
      "src/run/engine/gates/final-check.ts",
      "src/run/engine/gates/measure.ts",
      "src/run/engine/gates/plan-approve.ts",
    ],
  },
  {
    fn: "recordGate",
    allowed: [
      "src/run/engine/gates/common.ts",
      "src/run/engine/defer.ts",
      "src/run/engine/drive.ts",
      "src/run/engine/replace-verify.ts",
      "src/run/engine/replan.ts",
      "src/run/engine/spec-change.ts",
      "src/run/engine/gates/accept.ts",
      "src/run/engine/gates/answers.ts",
      "src/run/engine/gates/cleanup-off.ts",
      "src/run/engine/gates/limit.ts",
      "src/run/engine/gates/measure.ts",
      "src/run/engine/gates/plan-approve.ts",
      "src/run/engine/gates/plan-finish.ts",
      "src/run/engine/gates/spec-approve.ts",
      "src/run/engine/gates/spec-merge.ts",
    ],
  },
];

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
      if (g.allowed.includes(file)) continue;
      const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
      lines.forEach((ln, i) => {
        const t = ln.trim();
        if (isCommentLine(t)) return;
        if (!word.test(ln) || inTypeStatement(lines, i)) return;
        out.push({ rule: `${ENTRY_RULE}: ${g.fn}`, file, line: i + 1, import: t });
      });
    }
  }
  return out;
}
