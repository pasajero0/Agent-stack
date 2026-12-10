// Layer rule (ADR 0019). Reads every runtime import line of src/**/*.ts against the five layer rules of
// ADR 0011. The table is held here on purpose: .claude/gates.json is ignored by git, so this script must not read it.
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
    name: "installer does not use the driver",
    files: ["src/claude/*", "src/detect/*", "src/mcp/*", "src/usage/*"],
    forbid: ['"\\.\\./(commands|run)/'],
  },
  {
    name: "driver core uses only the shared kernel",
    files: ["src/run/*"],
    forbid: ['"\\./(engine|stats|metrics)/', '"\\.\\./(commands|claude|detect|mcp|usage)/'],
  },
  {
    name: "step machine uses the core, not reports or the installer",
    files: ["src/run/engine/*"],
    forbid: ['"\\.\\./(stats|metrics)/', '"\\.\\./\\.\\./(commands|claude|detect|mcp|usage)/'],
  },
  {
    name: "reports read run files only",
    files: ["src/run/stats/*", "src/run/metrics/*"],
    forbid: ['"\\.\\./engine/', '"\\.\\./\\.\\./(commands|claude|detect|mcp|usage)/'],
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

/** Layer violations in `files` (relative to root): [{rule, file, line, import}]. */
export function scanLayers(root, files) {
  const out = [];
  for (const layer of LAYERS) {
    const res = layer.files.map(globToRe);
    for (const file of files) {
      if (!res.some((r) => r.test(file))) continue;
      const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
      lines.forEach((ln, i) => {
        const t = ln.trim();
        if (isCommentLine(t)) return;
        if (!IMPORT_WORD.test(ln) || isTypeOnly(lines, i)) return;
        for (const p of layer.forbid) {
          if (new RegExp(p).test(ln)) out.push({ rule: layer.name, file, line: i + 1, import: t });
        }
      });
    }
  }
  return out;
}
