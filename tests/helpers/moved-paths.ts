/** Test helper of driverout1: proves that moved files have their new homes and that no line names an old path. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = fileURLToPath(new URL("../..", import.meta.url));

const SCAN_DIRS = ["src", "tests", "scripts"];
const ROOT_FILES = ["vitest.config.ts", "knip.json", ".knip-suppressions.json", "eslint-suppressions.json", ".dependency-cruiser.cjs", "package.json", ".jscpd.json"];
const EXT = /\.(?:ts|mts|mjs|cjs|json)$/;
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One line per problem: `<old> still exists` or `<new> is missing`. */
export function homeProblems(moves: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [from, to] of Object.entries(moves)) {
    if (existsSync(join(REPO, from))) out.push(`${from} still exists`);
    if (!existsSync(join(REPO, to))) out.push(`${to} is missing`);
  }
  return out;
}

function walk(dir: string, into: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(REPO, full);
    if (name === "node_modules" || rel === join("tests", "fixtures")) continue;
    if (statSync(full).isDirectory()) walk(full, into);
    else if (EXT.test(name) && !/^tests\/arch\/driverout1-[^/]*\.test\.ts$/.test(rel)) into.push(full);
  }
}

function filesToScan(): string[] {
  const files: string[] = [];
  for (const d of SCAN_DIRS) if (existsSync(join(REPO, d))) walk(join(REPO, d), files);
  for (const f of ROOT_FILES) if (existsSync(join(REPO, f))) files.push(join(REPO, f));
  return files;
}

const SPEC = /(?:\bfrom\s*|\bimport\s*\(?\s*|\bvi\.(?:mock|doMock|importActual)\s*\(\s*|\bnew URL\s*\(\s*)(["'`])(\.{1,2}\/[^"'`]*)\1/g;

/** Sorted lines `<file>:<line>: <text>` that still name an old path (a specifier, a quoted path, or quoted segments). */
export function oldPathUses(moves: Record<string, string>): string[] {
  const olds = Object.keys(moves);
  const oldSet = new Set(olds);
  // An old path counts only as a whole path: no [\w./-] before it, no [\w/-] after it.
  const quoted = new RegExp(`["'\`](?<![\\w./-]["'\`])(?:${olds.map(escape).join("|")})(?![\\w/-])`);
  const segments = olds.map((o) => new RegExp(o.split("/").map((s) => `["'\`]${escape(s)}["'\`]`).join("\\s*,\\s*")));
  const hits: string[] = [];
  for (const file of filesToScan()) {
    const rel = relative(REPO, file);
    readFileSync(file, "utf8").split("\n").forEach((text, i) => {
      let bad = quoted.test(text) || segments.some((re) => re.test(text));
      for (const m of text.matchAll(SPEC)) {
        const target = relative(REPO, resolve(dirname(file), m[2]!));
        if (oldSet.has(target) || oldSet.has(target.replace(/\.js$/, ".ts"))) bad = true;
      }
      if (bad) hits.push(`${rel}:${i + 1}: ${text.trim()}`);
    });
  }
  return hits.sort();
}
