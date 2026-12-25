// Core of the arch-scan rules (ADR 0019): walk files, read the baseline, print, exit code.
import fs from "node:fs";
import path from "node:path";

export function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

/** A copy of `base` with no GIT_* variable, so git acts on the folder it is given only. */
export const gitEnv = (base = process.env) =>
  Object.fromEntries(Object.entries(base).filter(([k]) => !k.startsWith("GIT_")));

export const posix = (p) => p.split(path.sep).join("/");

/** Sorted `.ts` files under `<root>/<sub>`, relative to root, with "/" separators. */
export function tsFiles(root, sub) {
  const dir = path.join(root, sub);
  if (!fs.existsSync(dir)) return [];
  return walk(dir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => posix(path.relative(root, f)))
    .sort();
}

/** True for a comment line (`//`, `*`, `/*`). */
export const isCommentLine = (t) => t.startsWith("//") || t.startsWith("*") || t.startsWith("/*");

export const TYPE_ONLY = /^\s*(import|export)\s+type\b/;

export const keyOf = (v) => `${v.file}\u0000${v.import}`;
export const deadKey = (d) => `${d.file}\u0000${d.name}`;

/**
 * The baseline file scripts/arch-baseline.json: `entries` (known one-entry violations, `{file, import}`), `headerless`,
 * `dupLists`, `blocksWithoutTest`, `testsReadClaude`, `testsReadMetrics`, `testsLeakTemp` (known findings of each rule).
 * `clones`, `dead` and `deadEntries` stay for the old scanner tests that wait for deletion; nothing else reads them.
 */
export function readBaseline(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** Prints the one-entry violations; returns how many are not in the baseline. */
export function printViolations(found, baselineEntries) {
  const baseline = new Set(baselineEntries.map(keyOf));
  let fresh = 0;
  for (const v of found) {
    console.log(`${v.rule} | ${v.file}:${v.line} | ${v.import}`);
    if (!baseline.has(keyOf(v))) fresh++;
  }
  return fresh;
}

/** Prints the error and exits 1 when there are fresh violations. */
export function finish(fresh) {
  if (fresh > 0) {
    console.error(`arch-scan: ${fresh} violation(s) not in scripts/arch-baseline.json`);
    process.exit(1);
  }
}
