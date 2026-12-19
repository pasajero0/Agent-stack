#!/usr/bin/env node
// Release check (CI): on a branch named release/X.Y.Z, package.json must say version X.Y.Z or later.
// "Later" because releases merge as a train (release/0.7.2 into release/0.7.1): the older branch then holds a newer version.
// An earlier version fails (a new release branch forgot to raise it); so does a missing or non-A.B.C version.
// Not caught here: a version raised too far (release/0.7.3 with package 0.8.0) passes; the tag check of the publish workflow
// (.github/workflows/publish.yml, "Check the tag matches the version") catches it at publish time.
// Usage: node scripts/release-version-check.mjs <branch> [path-to-package.json]
// Exit 1 with one message naming both versions on a problem; any other branch passes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const parts = (v) => v.split(".").map(Number);

/** Returns a problem message, or null when the branch is not a release branch or the package version is the branch version or later. */
export function checkRelease(branch, packagePath) {
  const m = /^release\/((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(String(branch ?? "").trim());
  if (!m) return null;
  const version = JSON.parse(readFileSync(packagePath, "utf8")).version;
  if (typeof version !== "string" || !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version)) {
    return `release check: branch ${branch} names version ${m[1]}, but package.json says ${version ?? "no version"} (not three plain numbers A.B.C)`;
  }
  const have = parts(version);
  const want = parts(m[1]);
  for (let i = 0; i < 3; i++) {
    if (have[i] > want[i]) return null;
    if (have[i] < want[i]) {
      return `release check: branch ${branch} names version ${m[1]}, but package.json says ${version}, which is earlier than the branch version`;
    }
  }
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const branch = process.argv[2] ?? "";
  const problem = checkRelease(branch, resolve(process.argv[3] ?? "package.json"));
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
}
