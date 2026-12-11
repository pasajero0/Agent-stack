// Machine-independence rule for tests. Counts test files that read the repo's own .claude/ folder, test files that make temp folders and never remove them, and test files that read the repo's own docs/metrics/*.csv.
import fs from "node:fs";
import path from "node:path";
import { tsFiles } from "./core.mjs";

const ROOT_NAMES = "ROOT|REPO_ROOT|REPO|repoRoot|process\\.cwd\\(\\)";
// join(ROOT, ".claude", ...), resolve(REPO_ROOT, ".claude/x"), join(process.cwd(), ".claude/x"): a path built from the repo root.
const FROM_ROOT = new RegExp(`\\b(?:join|resolve)\\(\\s*(?:${ROOT_NAMES})\\s*,[^)]*["'\`]\\.claude\\b`);
// A literal .claude/ path (resolved against the working folder) or a URL with .claude in it.
const LITERAL = /\b(?:readFileSync|readdirSync|existsSync|statSync|readFile)\(\s*["'`]\.claude\/|new URL\(\s*["'`](?:\.\.\/)*\.claude\b/;
const MKTEMP = /\bmkdtemp(?:Sync)?\(/;
const REMOVE = /\b(?:rmSync|rm)\(/;

/** True when the text reads a .claude/ path built from the repo root (not from a temp folder). */
export const readsOwnClaude = (src) => FROM_ROOT.test(src) || LITERAL.test(src);

/** True when the text makes a temp folder and has no rmSync or rm call. */
export const leaksTemp = (src) => MKTEMP.test(src) && !REMOVE.test(src);

// join(ROOT, "docs/metrics/runs.csv"), join(ROOT, "docs", "metrics", ...): a metrics path built from the repo root.
// The driver reuses a green base-check across a commit that changes only docs/metrics/*.csv (GENERATED_DATA in
// src/run/blocks/check/test-files.ts); that is true only while no test reads the repo's own tables.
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
