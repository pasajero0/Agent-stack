#!/usr/bin/env node
// Layer ratchet (ADR 0019). Reads every runtime import line of src/**/*.ts against the five layer rules of
// ADR 0011. The table is held here on purpose: .claude/gates.json is ignored by git, so this script must not read it.
// A violation that is not in scripts/arch-baseline.json fails the run (exit 1). The baseline may only shrink.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LAYERS = [
  { name: "helpers take nothing", files: ["src/utils/*"], forbid: ['"\\.\\./'] },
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

// One-entry rule: a guarded function may be named only in the files listed here (today's callers and its home).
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

const globToRe = (g) => new RegExp("^" + g.replace(/\./g, "\\.").replace(/\*/g, "[^/]*") + "$");
const IMPORT_WORD = /(^|[^A-Za-z0-9_])(import|from|require)([^A-Za-z0-9_]|$)/;
const TYPE_ONLY = /^\s*(import|export)\s+type\b/;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

/** True when the line belongs to a type-only statement (`import type`, `export type ... from`), also over many lines. */
function isTypeOnly(lines, i) {
  for (let j = i; j >= 0 && j > i - 200; j--) {
    if (TYPE_ONLY.test(lines[j])) return true;
    if (/^\s*(import|export)\b/.test(lines[j])) return false;
  }
  return false;
}

/**
 * Scan `<root>/src/**\/*.ts`. Returns [{rule, file, line, import}] with `file` relative to root, with "/" separators.
 */
export function scan(root = ".") {
  const srcDir = path.join(root, "src");
  if (!fs.existsSync(srcDir)) return [];
  const files = walk(srcDir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => path.relative(root, f).split(path.sep).join("/"))
    .sort();
  const out = [];
  for (const layer of layers()) {
    const res = layer.files.map(globToRe);
    for (const file of files) {
      if (!res.some((r) => r.test(file))) continue;
      const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
      lines.forEach((ln, i) => {
        const t = ln.trim();
        if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
        if (!IMPORT_WORD.test(ln) || isTypeOnly(lines, i)) return;
        for (const p of layer.forbid) {
          if (new RegExp(p).test(ln)) out.push({ rule: layer.name, file, line: i + 1, import: t });
        }
      });
    }
  }
  return [...out, ...scanEntries(root, files)];
}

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
function scanEntries(root, files) {
  const out = [];
  for (const g of ENTRY_GUARDS) {
    const word = new RegExp(`(^|[^A-Za-z0-9_$])${g.fn}([^A-Za-z0-9_$]|$)`);
    for (const file of files) {
      if (g.allowed.includes(file)) continue;
      const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
      lines.forEach((ln, i) => {
        const t = ln.trim();
        if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
        if (!word.test(ln) || inTypeStatement(lines, i)) return;
        out.push({ rule: `${ENTRY_RULE}: ${g.fn}`, file, line: i + 1, import: t });
      });
    }
  }
  return out;
}

function layers() {
  return LAYERS;
}

export const keyOf = (v) => `${v.file}\u0000${v.import}`;

export function readBaseline(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const here = path.dirname(fileURLToPath(import.meta.url));

function main() {
  const root = path.resolve(here, "..");
  const baseline = new Set(readBaseline(path.join(here, "arch-baseline.json")).map(keyOf));
  const found = scan(root);
  let fresh = 0;
  for (const v of found) {
    console.log(`${v.rule} | ${v.file}:${v.line} | ${v.import}`);
    if (!baseline.has(keyOf(v))) fresh++;
  }
  if (fresh > 0) {
    console.error(`arch-scan: ${fresh} violation(s) not in scripts/arch-baseline.json`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
