// @deprecated delete: replaced by dependency-cruiser (.dependency-cruiser.cjs)
// Layer rule (ADR 0019). Reads every runtime import line of src/**/*.ts against the layer rules. The table is held
// here on purpose: .claude/gates.json is ignored by git, so this script must not read it.
// Two kinds of rule: `forbid` (regex on the import line: helpers, shared kernel, installer) and `allow` (the driver:
// each relative import is resolved to its file, and the layer and the group of both ends are compared).
import fs from "node:fs";
import path from "node:path";
import { isCommentLine, TYPE_ONLY } from "./core.mjs";

/** Driver rule name for an import of the installer or the entry. */
export const DRIVER_OUTSIDE = "driver does not use the installer or the entry";
const OUTSIDE = /^src\/(commands|claude|detect|mcp|usage)(\/|\.ts$)/;
const DRIVER_FILE = /^src\/run\/(core|adapters|blocks|flows|reports)\/([^/]+)\//;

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
  // `allow`: the driver layers this layer may import, any group. `ownGroup`: the same layer only in the same group.
  { name: "driver core imports core only", files: ["src/run/core/*/*"], allow: ["core"] },
  {
    name: "driver adapters import core and adapters",
    files: ["src/run/adapters/*/*"],
    allow: ["core", "adapters"],
  },
  {
    name: "driver blocks import core, adapters and their own block",
    files: ["src/run/blocks/*/*"],
    allow: ["core", "adapters"],
    ownGroup: true,
  },
  {
    name: "driver flows import core, adapters, blocks and flows",
    files: ["src/run/flows/*/*"],
    allow: ["core", "adapters", "blocks", "flows"],
  },
  { name: "driver reports import core and reports", files: ["src/run/reports/*/*"], allow: ["core", "reports"] },
];

const globToRe = (g) => new RegExp("^" + g.replace(/\./g, "\\.").replace(/\*/g, "[^/]*") + "$");
const IMPORT_WORD = /(^|[^A-Za-z0-9_])(import|from|require)([^A-Za-z0-9_]|$)/;
const RELATIVE_SPEC = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*["'](\.{1,2}\/[^"']*)["']/g;

/** True when the line belongs to a type-only statement (`import type`, `export type ... from`), also over many lines. */
function isTypeOnly(lines, i) {
  for (let j = i; j >= 0 && j > i - 200; j--) {
    if (TYPE_ONLY.test(lines[j])) return true;
    if (/^\s*(import|export)\b/.test(lines[j])) return false;
  }
  return false;
}

/** `{layer, group}` of a driver file path, or null when the path is not in a driver layer folder. */
export function driverPlace(file) {
  const m = DRIVER_FILE.exec(file);
  return m ? { layer: m[1], group: m[2] } : null;
}

/** The repo path a relative import of `file` points at (`.js` read as `.ts`). */
export function resolveImport(file, spec) {
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
  return target.replace(/\.js$/, ".ts");
}

/** The rule name an import of `target` from `file` breaks under driver rule `layer`, or null when allowed. */
function driverBreak(layer, file, target) {
  if (OUTSIDE.test(target)) return DRIVER_OUTSIDE;
  const to = driverPlace(target);
  if (!to) return null;
  if (layer.allow.includes(to.layer)) return null;
  const from = driverPlace(file);
  if (layer.ownGroup && from && to.layer === from.layer && to.group === from.group) return null;
  return layer.name;
}

/** Runtime import lines of `file`: [{line, text, specs}] with the relative specs of each line. */
function runtimeImportLines(root, file) {
  const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
  const out = [];
  lines.forEach((ln, i) => {
    const t = ln.trim();
    if (isCommentLine(t)) return;
    if (!IMPORT_WORD.test(ln) || isTypeOnly(lines, i)) return;
    out.push({ line: i + 1, raw: ln, text: t, specs: [...ln.matchAll(RELATIVE_SPEC)].map((m) => m[1]) });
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
        const rules = layer.allow
          ? imp.specs.map((s) => driverBreak(layer, file, resolveImport(file, s))).filter(Boolean)
          : layer.forbid.filter((p) => new RegExp(p).test(imp.raw)).map(() => layer.name);
        for (const rule of rules) out.push({ rule, file, line: imp.line, import: imp.text });
      }
    }
  }
  return out;
}
