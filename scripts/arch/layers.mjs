// @deprecated delete: replaced by dependency-cruiser (.dependency-cruiser.cjs)
// Layer rule (ADR 0019). Reads every runtime import line of src/**/*.ts against the layer rules. The table is held
// here on purpose: .claude/gates.json is ignored by git, so this script must not read it.
// Each rule has `forbid`: regexes on the import line (helpers, shared kernel, installer).
import fs from "node:fs";
import path from "node:path";
import { isCommentLine, TYPE_ONLY } from "./core.mjs";

export const LAYERS = [
  { name: "helpers take nothing", files: ["src/utils/*"], forbid: ['"\\.\\./'] },
  {
    name: "shared kernel takes only helpers",
    files: ["src/shared/*"],
    forbid: ['"\\.\\./(?!utils/)'],
  },
  {
    name: "installer does not use the commands",
    files: ["src/claude/*", "src/detect/*", "src/mcp/*", "src/usage/*"],
    forbid: ['"\\.\\./commands/'],
  },
];

const globToRe = (g) => new RegExp("^" + g.replace(/\./g, "\\.").replace(/\*/g, "[^/]*") + "$");
const IMPORT_WORD = /(^|[^A-Za-z0-9_])(import|from|require)([^A-Za-z0-9_]|$)/;

/** True when the line belongs to a type-only statement (`import type`, `export type ... from`), also over many lines. */
function isTypeOnly(lines, i) {
  for (let j = i; j >= 0 && j > i - 200; j--) {
    if (TYPE_ONLY.test(lines[j])) return true;
    if (/^\s*(import|export)\b/.test(lines[j])) return false;
  }
  return false;
}

/** Runtime import lines of `file`: [{line, raw, text}]. */
function runtimeImportLines(root, file) {
  const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
  const out = [];
  lines.forEach((ln, i) => {
    const t = ln.trim();
    if (isCommentLine(t)) return;
    if (!IMPORT_WORD.test(ln) || isTypeOnly(lines, i)) return;
    out.push({ line: i + 1, raw: ln, text: t });
  });
  return out;
}

/** Layer violations in `files` (relative to root): [{rule, file, line, import}]. */
export function scanLayers(root, files) {
  const out = [];
  for (const layer of LAYERS) {
    const res = layer.files.map(globToRe);
    for (const file of files) {
      if (!res.some((r) => r.test(file))) continue;
      for (const imp of runtimeImportLines(root, file)) {
        for (const p of layer.forbid) {
          if (new RegExp(p).test(imp.raw)) out.push({ rule: layer.name, file, line: imp.line, import: imp.text });
        }
      }
    }
  }
  return out;
}
