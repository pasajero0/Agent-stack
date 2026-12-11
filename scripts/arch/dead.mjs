// Dead-code ratchet (ADR 0019). An export of src/**/*.ts that no other file under src/ imports or re-exports is dead.
// The package entry (src/index.ts and src/cli.ts) is not checked: nothing imports it by design. A name that only
// tests import is listed apart as "used by tests only", and it still counts as dead.
// An exported type, interface or enum also counts as used when an exported declaration of its own file refers to it.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { posix, walk } from "./core.mjs";

export const DEAD_ENTRY_FILES = ["src/index.ts", "src/cli.ts"];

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

const isTypeLike = (st) =>
  ts.isTypeAliasDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isEnumDeclaration(st);

/**
 * Exported types, interfaces and enums of a file that an exported declaration of the same file reaches: directly, or
 * through another type of the file. A caller of an exported function never imports the types of its parameters.
 * Roots are the exported declarations that are not types (functions, constants, classes, `export default`).
 */
function typesReachedInFile(sf) {
  const hasMod = (n, kind) => (ts.getModifiers(n) || []).some((m) => m.kind === kind);
  const typeDecls = new Map(); // name -> declaration node
  const valueDecls = new Map(); // name -> declaration node
  const roots = [];
  const clauseNames = [];
  for (const st of sf.statements) {
    if (isTypeLike(st)) typeDecls.set(st.name.text, st);
    else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) valueDecls.set(d.name.text, st);
    } else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) valueDecls.set(st.name.text, st);
    if (ts.isExportAssignment(st)) roots.push(st);
    else if (ts.isExportDeclaration(st)) {
      if (!st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) {
        for (const el of st.exportClause.elements) clauseNames.push((el.propertyName ?? el.name).text);
      }
    } else if (!isTypeLike(st) && hasMod(st, ts.SyntaxKind.ExportKeyword)) roots.push(st);
  }
  for (const n of clauseNames) if (valueDecls.has(n)) roots.push(valueDecls.get(n));
  const reached = new Set();
  const queue = [];
  const scan = (node) => {
    const visit = (n) => {
      if (ts.isIdentifier(n) && typeDecls.has(n.text) && !reached.has(n.text)) {
        reached.add(n.text);
        queue.push(typeDecls.get(n.text));
      }
      ts.forEachChild(n, visit);
    };
    visit(node);
  };
  for (const r of roots) scan(r);
  while (queue.length) scan(queue.pop());
  return reached;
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
    const sf = parse(f);
    const reached = typesReachedInFile(sf);
    const exportedTypes = new Set(sf.statements.filter(isTypeLike).map((st) => st.name.text));
    for (const name of new Set(exportedNames(sf))) {
      if (u && (u.has("*") || u.has(name))) continue;
      if (exportedTypes.has(name) && reached.has(name)) continue;
      dead.push({ file: rel, name });
      if (t && (t.has("*") || t.has(name))) testsOnly.push({ file: rel, name });
    }
  }
  const cmp = (a, b) => (a.file + "\u0000" + a.name < b.file + "\u0000" + b.name ? -1 : 1);
  return { dead: dead.sort(cmp), testsOnly: testsOnly.sort(cmp) };
}
