#!/usr/bin/env node
// Layer ratchet (ADR 0019). Reads every runtime import line of src/**/*.ts against the five layer rules of
// ADR 0011. The table is held here on purpose: .claude/gates.json is ignored by git, so this script must not read it.
// A violation that is not in scripts/arch-baseline.json fails the run (exit 1). The baseline may only shrink.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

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

/** The baseline file: `{ entries: [{file, import}], clones: number }`. */
export function readBaseline(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// Clone ratchet (ADR 0019). A clone pair is two places in src/run/**/*.ts with the same CLONE_MIN tokens.
// Tokens: no comments; identifiers -> I, strings -> S, numbers -> N; keywords and punctuation stay.
export const CLONE_MIN = 60;
const CLONE_KEYWORDS = new Set(
  "const let if else return for of in await async function throw new try catch continue break typeof null undefined true false export import from type interface switch case default while".split(
    " ",
  ),
);
// A window seen in more than CLONE_MAX_PLACES places keeps its first places only: it still gives pairs, so it counts.
const CLONE_MAX_PLACES = 50;
// Files that are data tables: their rows look alike by design, so the clone count skips them.
export const DATA_FILES = [
  { file: "src/run/engine/transitions.ts", reason: "the step transition table: one row per step, rows share one shape" },
];
const TOKEN_RE =
  /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|(\n)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|([A-Za-z_$][\w$]*)|(\d+(?:\.\d+)?)|(\S)/g;

/** Returns [[token, line]] of one source text. */
export function tokenize(src) {
  const out = [];
  let line = 1;
  const nl = (s) => (s.match(/\n/g) || []).length;
  for (const m of src.matchAll(TOKEN_RE)) {
    if (m[1] !== undefined) line += nl(m[1]);
    else if (m[2] !== undefined) line++;
    else if (m[3] !== undefined) {
      out.push(["S", line]);
      line += nl(m[3]);
    } else if (m[4] !== undefined) out.push([CLONE_KEYWORDS.has(m[4]) ? m[4] : "I", line]);
    else if (m[5] !== undefined) out.push(["N", line]);
    else out.push([m[6], line]);
  }
  return out;
}

/** Returns {count, pairs}; pairs are [{n, a, b}] longest first, a and b as "file:first-last". */
export function scanClones(root = ".") {
  const dir = path.join(root, "src", "run");
  if (!fs.existsSync(dir)) return { count: 0, pairs: [] };
  const files = walk(dir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => path.relative(root, f).split(path.sep).join("/"))
    .sort();
  const toks = {};
  const index = new Map();
  for (const f of files) {
    if (DATA_FILES.some((d) => d.file === f)) continue;
    const t = tokenize(fs.readFileSync(path.join(root, f), "utf8"));
    toks[f] = t;
    for (let i = 0; i + CLONE_MIN <= t.length; i++) {
      const key = t
        .slice(i, i + CLONE_MIN)
        .map((x) => x[0])
        .join(" ");
      const places = index.get(key);
      if (!places) index.set(key, [[f, i]]);
      else if (places.length < CLONE_MAX_PLACES) places.push([f, i]);
    }
  }
  const raw = [];
  for (const places of index.values()) {
    for (let a = 0; a < places.length; a++) {
      for (let b = a + 1; b < places.length; b++) {
        const [fa, ia] = places[a];
        const [fb, ib] = places[b];
        if (fa === fb && Math.abs(ia - ib) < CLONE_MIN) continue;
        // A pair whose previous tokens also match is the continuation of an earlier pair: counted there.
        if (ia > 0 && ib > 0 && toks[fa][ia - 1][0] === toks[fb][ib - 1][0]) continue;
        let n = CLONE_MIN;
        while (toks[fa][ia + n] && toks[fb][ib + n] && toks[fa][ia + n][0] === toks[fb][ib + n][0]) n++;
        raw.push({ fa, fb, sa: ia, ea: ia + n, sb: ib, eb: ib + n });
      }
    }
  }
  // Windows that overlap in both places are one region pair (union-find), so a table row or a shifted copy counts once.
  const parent = raw.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const overlap = (s1, e1, s2, e2) => s1 < e2 && s2 < e1;
  for (let i = 0; i < raw.length; i++) {
    for (let j = i + 1; j < raw.length; j++) {
      const x = raw[i];
      const y = raw[j];
      if (x.fa === y.fa && x.fb === y.fb && overlap(x.sa, x.ea, y.sa, y.ea) && overlap(x.sb, x.eb, y.sb, y.eb)) {
        parent[find(j)] = find(i);
      }
    }
  }
  const regions = new Map();
  raw.forEach((r, i) => {
    const k = find(i);
    const g = regions.get(k);
    if (!g) regions.set(k, { ...r });
    else {
      g.sa = Math.min(g.sa, r.sa);
      g.ea = Math.max(g.ea, r.ea);
      g.sb = Math.min(g.sb, r.sb);
      g.eb = Math.max(g.eb, r.eb);
    }
  });
  const pairs = [...regions.values()].map((g) => ({
    n: Math.max(g.ea - g.sa, g.eb - g.sb),
    a: `${g.fa}:${toks[g.fa][g.sa][1]}-${toks[g.fa][g.ea - 1][1]}`,
    b: `${g.fb}:${toks[g.fb][g.sb][1]}-${toks[g.fb][g.eb - 1][1]}`,
  }));
  pairs.sort((x, y) => y.n - x.n);
  return { count: pairs.length, pairs };
}

// Dead-code ratchet (ADR 0019). An export of src/**/*.ts that no other file under src/ imports or re-exports is dead.
// The package entry (src/index.ts and src/cli.ts) is not checked: nothing imports it by design. A name that only
// tests import is listed apart as "used by tests only", and it still counts as dead.
export const DEAD_ENTRY_FILES = ["src/index.ts", "src/cli.ts"];

const posix = (p) => p.split(path.sep).join("/");

/** Names exported by a source file, as written for the outside. Re-exports with `from` are pass-through: not listed. */
function exportedNames(sf) {
  const names = [];
  const hasMod = (n, kind) => (ts.getModifiers(n) || []).some((m) => m.kind === kind);
  const bindings = (b) => {
    if (ts.isIdentifier(b)) names.push(b.text);
    else for (const el of b.elements) if (ts.isBindingElement(el)) bindings(el.name);
  };
  for (const st of sf.statements) {
    if (ts.isExportAssignment(st)) names.push("default");
    else if (ts.isExportDeclaration(st)) {
      if (!st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) {
        for (const el of st.exportClause.elements) names.push(el.name.text);
      }
    } else if (hasMod(st, ts.SyntaxKind.ExportKeyword)) {
      if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) bindings(d.name);
      else if (hasMod(st, ts.SyntaxKind.DefaultKeyword)) names.push("default");
      else if (st.name && (ts.isIdentifier(st.name) || ts.isStringLiteral(st.name))) names.push(st.name.text);
    }
  }
  return names;
}

/** Uses in one file: [{target (absolute path), names (Set, "*" means all)}] for relative module specifiers. */
function usesOf(sf, resolve) {
  const out = [];
  const add = (spec, names) => {
    const target = resolve(spec);
    if (target) out.push({ target, names });
  };
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const c = st.importClause;
      if (!c) continue;
      const names = new Set();
      if (c.name) names.add("default");
      if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) names.add("*");
      else if (c.namedBindings) for (const el of c.namedBindings.elements) names.add((el.propertyName ?? el.name).text);
      add(st.moduleSpecifier.text, names);
    } else if (ts.isExportDeclaration(st) && st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
      const names = new Set();
      if (st.exportClause && ts.isNamedExports(st.exportClause)) {
        for (const el of st.exportClause.elements) names.add((el.propertyName ?? el.name).text);
      } else names.add("*");
      add(st.moduleSpecifier.text, names);
    } else if (ts.isImportEqualsDeclaration(st) && ts.isExternalModuleReference(st.moduleReference)) {
      if (ts.isStringLiteral(st.moduleReference.expression)) add(st.moduleReference.expression.text, new Set(["*"]));
    }
  }
  // import("./x.js") and `typeof import("./x.js")` anywhere: every name of the module counts as used.
  const visit = (n) => {
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const a = n.arguments[0];
      if (a && ts.isStringLiteral(a)) add(a.text, new Set(["*"]));
    } else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument) && ts.isStringLiteral(n.argument.literal)) {
      add(n.argument.literal.text, new Set(["*"]));
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/**
 * Returns {dead, testsOnly}: both are [{file, name}] sorted; testsOnly is the part of dead that tests import.
 */
export function scanDead(root = ".") {
  const srcDir = path.join(root, "src");
  if (!fs.existsSync(srcDir)) return { dead: [], testsOnly: [] };
  const testDir = path.join(root, "tests");
  const srcFiles = walk(srcDir).filter((f) => f.endsWith(".ts"));
  const testFiles = fs.existsSync(testDir) ? walk(testDir).filter((f) => f.endsWith(".ts")) : [];
  const known = new Set(srcFiles.map((f) => posix(path.resolve(f))));
  const parse = (f) => ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.ES2022, true);
  const resolverFor = (file) => (spec) => {
    if (!spec.startsWith(".")) return null;
    const base = posix(path.resolve(path.dirname(file), spec));
    const stem = base.replace(/\.(js|mjs|ts)$/, "");
    return [`${stem}.ts`, `${base}.ts`, `${base}/index.ts`, base].find((c) => known.has(c)) ?? null;
  };
  const used = new Map(); // target -> Set of names used by another src file
  const usedByTests = new Map();
  const collect = (files, into, skipSelf) => {
    for (const f of files) {
      const self = posix(path.resolve(f));
      for (const u of usesOf(parse(f), resolverFor(f))) {
        if (skipSelf && u.target === self) continue;
        const set = into.get(u.target) ?? new Set();
        for (const n of u.names) set.add(n);
        into.set(u.target, set);
      }
    }
  };
  collect(srcFiles, used, true);
  collect(testFiles, usedByTests, false);
  const dead = [];
  const testsOnly = [];
  for (const f of srcFiles) {
    const rel = posix(path.relative(root, f));
    if (DEAD_ENTRY_FILES.includes(rel)) continue;
    const abs = posix(path.resolve(f));
    const u = used.get(abs);
    const t = usedByTests.get(abs);
    for (const name of new Set(exportedNames(parse(f)))) {
      if (u && (u.has("*") || u.has(name))) continue;
      dead.push({ file: rel, name });
      if (t && (t.has("*") || t.has(name))) testsOnly.push({ file: rel, name });
    }
  }
  const cmp = (a, b) => (a.file + "\u0000" + a.name < b.file + "\u0000" + b.name ? -1 : 1);
  return { dead: dead.sort(cmp), testsOnly: testsOnly.sort(cmp) };
}

export const deadKey = (d) => `${d.file}\u0000${d.name}`;

const here = path.dirname(fileURLToPath(import.meta.url));

function main() {
  const root = path.resolve(here, "..");
  const file = readBaseline(path.join(here, "arch-baseline.json"));
  const baseline = new Set(file.entries.map(keyOf));
  const found = scan(root);
  let fresh = 0;
  for (const v of found) {
    console.log(`${v.rule} | ${v.file}:${v.line} | ${v.import}`);
    if (!baseline.has(keyOf(v))) fresh++;
  }
  const clones = scanClones(root);
  console.log(`clone pairs of ${CLONE_MIN}+ tokens in src/run: ${clones.count} (baseline ${file.clones})`);
  for (const p of clones.pairs.slice(0, 5)) console.log(`  ${p.n} tokens: ${p.a}  ${p.b}`);
  if (clones.count < file.clones) {
    console.log(`arch-scan: lower "clones" in scripts/arch-baseline.json to ${clones.count}`);
  }
  const { dead, testsOnly } = scanDead(root);
  const deadKnown = new Set((file.deadEntries ?? []).map(deadKey));
  const freshDead = dead.filter((d) => !deadKnown.has(deadKey(d)));
  console.log(`dead exports in src: ${dead.length} (baseline ${file.dead ?? 0}), used by tests only: ${testsOnly.length}`);
  if (dead.length < (file.dead ?? 0)) {
    console.log(`arch-scan: remove the fixed entries from "deadEntries" in scripts/arch-baseline.json, and set "dead" to ${dead.length}`);
  }
  for (const d of freshDead) console.error(`new dead export: ${d.file} ${d.name}`);
  if (freshDead.length > 0) fresh += freshDead.length;
  if (fresh > 0) {
    console.error(`arch-scan: ${fresh} violation(s) not in scripts/arch-baseline.json`);
    process.exit(1);
  }
  if (clones.count > file.clones) {
    console.error(`arch-scan: ${clones.count} clone pairs, baseline allows ${file.clones}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
