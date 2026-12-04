#!/usr/bin/env node
// Import cycles: strongly connected groups of relative imports under src/ (Q1).
// Parses with the project's own `typescript` package; adds no dependency.
//   red:       a group that holds a runtime import cycle (the cycle exists when the code runs)
//   type-only: a group whose cycle needs a type-only import; reported, never red
// Usage: node .claude/bin/import-cycles.mjs [project dir] [source dir, default src]
// Exit:  0 no red group · 1 a red group · 3 cannot run (no typescript package, no source files)
// A crash also exits 1 but prints no red line; health treats that, and any other exit, as cannot run.
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(process.argv[2] ?? process.cwd());
const srcDir = join(root, process.argv[3] ?? "src");

let ts;
try {
  ts = createRequire(join(root, "package.json"))("typescript");
} catch {
  process.exit(3);
}
if (!existsSync(srcDir)) process.exit(3);

const SOURCE = /\.(ts|tsx|mts)$/;
function walk(dir, out) {
  for (const name of readdirSync(dir).sort()) {
    if (name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (SOURCE.test(name) && !name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}
const files = walk(srcDir, []);
if (files.length === 0) process.exit(3);
const known = new Set(files);

function resolveSpec(from, spec) {
  if (!spec.startsWith(".")) return null;
  const base = resolve(dirname(from), spec).replace(/\.(m|c)?js$/, "");
  for (const c of [`${base}.ts`, `${base}.tsx`, `${base}.mts`, join(base, "index.ts")]) if (known.has(c)) return c;
  return null;
}

/** Edges per file: {to, type}. `type` is true when the import is erased at run time. */
function edgesOf(file) {
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const out = [];
  const add = (spec, type) => {
    const to = resolveSpec(file, spec);
    if (to !== null && to !== file) out.push({ to, type });
  };
  const visit = (n) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const c = n.importClause;
      let type = false;
      if (c !== undefined) {
        const named = c.namedBindings !== undefined && ts.isNamedImports(c.namedBindings) ? c.namedBindings.elements : null;
        type = c.isTypeOnly || (c.name === undefined && named !== null && named.length > 0 && named.every((e) => e.isTypeOnly));
      }
      add(n.moduleSpecifier.text, type);
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier !== undefined && ts.isStringLiteral(n.moduleSpecifier)) {
      const named = n.exportClause !== undefined && ts.isNamedExports(n.exportClause) ? n.exportClause.elements : null;
      add(n.moduleSpecifier.text, n.isTypeOnly || (named !== null && named.length > 0 && named.every((e) => e.isTypeOnly)));
    } else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const a = n.arguments[0];
      if (a !== undefined && ts.isStringLiteral(a)) add(a.text, false);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Tarjan: groups of 2 or more nodes of `nodes`, following `next`. */
function groups(nodes, next) {
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const found = [];
  let counter = 0;
  const connect = (v) => {
    index.set(v, counter);
    low.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);
    for (const w of next(v)) {
      if (!index.has(w)) {
        connect(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) === index.get(v)) {
      const group = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        group.push(w);
      } while (w !== v);
      if (group.length > 1) found.push(group);
    }
  };
  for (const v of nodes) if (!index.has(v)) connect(v);
  return found;
}

const edges = new Map(files.map((f) => [f, edgesOf(f)]));
const all = (v) => edges.get(v).map((e) => e.to);
const runtime = (v) => edges.get(v).filter((e) => !e.type).map((e) => e.to);

const redSets = groups(files, runtime);
const redFiles = new Set(redSets.flat());
const name = (f) => relative(root, f).split("\\").join("/");
const line = (kind, g) => `${kind}: ${g.map(name).sort().join(" ")}`;

let red = 0;
for (const g of redSets) {
  red++;
  console.log(line("red", g));
}
for (const g of groups(files, all)) {
  if (g.every((f) => redFiles.has(f))) continue;
  console.log(line("type-only", g));
}
process.exit(red > 0 ? 1 : 0);
