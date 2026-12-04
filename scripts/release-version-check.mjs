#!/usr/bin/env node
// Release check (CI): on a branch named release/X.Y.Z, package.json must say version X.Y.Z.
// Usage: node scripts/release-version-check.mjs <branch> [path-to-package.json]
// Exit 1 with one message naming both versions on a mismatch; any other branch passes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Returns a problem message, or null when the branch is not a release branch or the version matches. */
export function checkRelease(branch, packagePath) {
  const m = /^release\/(\d+\.\d+\.\d+)$/.exec(String(branch ?? "").trim());
  if (!m) return null;
  const version = JSON.parse(readFileSync(packagePath, "utf8")).version;
  if (version === m[1]) return null;
  return `release check: branch ${branch} names version ${m[1]}, but package.json says ${version ?? "no version"}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const branch = process.argv[2] ?? "";
  const problem = checkRelease(branch, resolve(process.argv[3] ?? "package.json"));
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
}
