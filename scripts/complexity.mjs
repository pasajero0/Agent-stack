#!/usr/bin/env node
// @deprecated delete: replaced by ESLint complexity (eslint.config.mjs)
// Cyclomatic complexity of each function in the given TypeScript files.
// This is the McCabe measure (decision points), not the sub-task size that "Complexity" means in the glossary.
// Usage: node scripts/complexity.mjs [--report] <file...>
// Default: prints one number, the count of functions with cyclomatic complexity over 10.
// --report: prints the 10 most complex functions (file:line name cyclomatic complexity), then count, median and max.
// Counted: if, loops, case, catch, ?:, &&, ||, ??, &&=, ||=, ??=.
// Exit 0 when measured, 2 when a file cannot be read.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const LIMIT = 10;

const DECISIONS = new Set([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.CaseClause,
  ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.ConditionalExpression,
]);

const LOGICAL = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

function isFunction(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

function nameOf(node) {
  if (ts.isConstructorDeclaration(node)) return "constructor";
  if (node.name) return node.name.getText();
  const p = node.parent;
  if (p && ts.isVariableDeclaration(p)) return p.name.getText();
  if (p && ts.isPropertyAssignment(p)) return p.name.getText();
  if (p && ts.isPropertyDeclaration(p)) return p.name.getText();
  return "<anonymous>";
}

/** Complexity of one function: 1 plus its decision points, nested functions excluded. */
function measure(fn) {
  let n = 1;
  const visit = (node) => {
    if (DECISIONS.has(node.kind)) n++;
    else if (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind)) n++;
    ts.forEachChild(node, (c) => {
      if (!isFunction(c)) visit(c);
    });
  };
  if (fn.body) visit(fn.body);
  return n;
}

/** Returns [{ file, line, name, complexity }] for every function in the source text. */
export function analyze(file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out = [];
  const walk = (node) => {
    if (isFunction(node) && node.body) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      out.push({ file, line, name: nameOf(node), complexity: measure(node) });
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return out;
}

function median(sorted) {
  if (sorted.length === 0) return 0;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Runs the script. `write` gets each output line, `warn` each error line. Returns the exit code. */
export function main(argv, write = (line) => console.log(line), warn = (line) => console.error(line)) {
  const report = argv.includes("--report");
  const files = argv.filter((a) => a !== "--report");
  const all = [];
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch (e) {
      warn(`complexity: cannot read ${file}: ${e.code ?? e.message}`);
      return 2;
    }
    all.push(...analyze(file, text));
  }
  if (!report) {
    write(String(all.filter((f) => f.complexity > LIMIT).length));
    return 0;
  }
  const top = [...all].sort((a, b) => b.complexity - a.complexity).slice(0, 10);
  for (const f of top) write(`${f.file}:${f.line} ${f.name} ${f.complexity}`);
  const values = all.map((f) => f.complexity).sort((a, b) => a - b);
  const max = values.length ? values[values.length - 1] : 0;
  write(`functions ${all.length}, cyclomatic complexity median ${median(values)}, max ${max}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
