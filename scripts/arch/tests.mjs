// Machine-independence rule for tests. Counts test files that read the repo's own .claude/ folder, test files that make temp folders and never remove them, and test files that read the repo's own docs/metrics/*.csv.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { tsFiles } from "./core.mjs";

const ROOT_NAMES = "ROOT|REPO_ROOT|REPO|repoRoot|process\\.cwd\\(\\)";
// join(ROOT, ".claude", ...), resolve(REPO_ROOT, ".claude/x"), join(process.cwd(), ".claude/x"): a path built from the repo root.
const FROM_ROOT = new RegExp(`\\b(?:join|resolve)\\(\\s*(?:${ROOT_NAMES})\\s*,[^)]*["'\`]\\.claude\\b`);
// A literal .claude/ path (resolved against the working folder) or a URL with .claude in it.
const LITERAL = /\b(?:readFileSync|readdirSync|existsSync|statSync|readFile)\(\s*["'`]\.claude\/|new URL\(\s*["'`](?:\.\.\/)*\.claude\b/;
const MKTEMP = new Set(["mkdtemp", "mkdtempSync"]);
const REMOVE = new Set(["rmSync", "rm"]);

/** Names called in the code of `src`: comments and strings are not code, so they never count. */
function calledNames(src) {
  const names = new Set();
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee)) names.add(callee.text);
      else if (ts.isPropertyAccessExpression(callee)) names.add(callee.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("x.ts", src, ts.ScriptTarget.Latest, true));
  return names;
}

/** True when the text reads a .claude/ path built from the repo root (not from a temp folder). */
export const readsOwnClaude = (src) => FROM_ROOT.test(src) || LITERAL.test(src);

/** True when the text makes a temp folder and has no rmSync or rm call. */
export const leaksTemp = (src) => {
  const names = calledNames(src);
  return [...MKTEMP].some((n) => names.has(n)) && ![...REMOVE].some((n) => names.has(n));
};

// join(ROOT, "docs/metrics/runs.csv"), join(ROOT, "docs", "metrics", ...): a metrics path built from the repo root.
// The tables are generated data: a test that reads the repo's own ones turns red or green with a commit of numbers only.
const METRICS_FROM_ROOT = new RegExp(`\\b(?:join|resolve)\\(\\s*(?:${ROOT_NAMES})\\s*,[^)]*["'\`]docs["'\`]?\\s*,?\\s*["'\`]?/?metrics\\b|\\b(?:join|resolve)\\(\\s*(?:${ROOT_NAMES})\\s*,[^)]*["'\`]docs/metrics\\b`);
const METRICS_LITERAL = /\b(?:readFileSync|readdirSync|existsSync|statSync|readFile)\(\s*["'`]docs\/metrics\//;

/** True when the text reads a docs/metrics/ path built from the repo root (not from a temp folder). */
export const readsOwnMetrics = (src) => METRICS_FROM_ROOT.test(src) || METRICS_LITERAL.test(src);

/** `{ claude: [file], tmp: [file], metrics: [file] }`: sorted test files under tests/ of the repo at `root`. */
export function scanTests(root = ".") {
  const claude = [];
  const tmp = [];
  const metrics = [];
  for (const f of tsFiles(root, "tests")) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    if (readsOwnClaude(src)) claude.push(f);
    if (leaksTemp(src)) tmp.push(f);
    if (readsOwnMetrics(src)) metrics.push(f);
  }
  return { claude, tmp, metrics };
}
