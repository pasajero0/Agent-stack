#!/usr/bin/env node
// CI decision: do the slow tests and the process tests run?
// Usage: git diff --name-only <base> HEAD | node scripts/ci-full.mjs
// Prints "false" when every changed file is Markdown or under docs/; otherwise "true".
// An empty list means the changes are unknown, so it prints "true" (run everything).
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

/** True when the file needs no code checks: a Markdown file or a file under docs/. */
export function isDocOnly(file) {
  const f = file.trim().replace(/^\.\//, "");
  return /\.md$/i.test(f) || f.startsWith("docs/");
}

/** Returns true (run the slow tests) unless the list is non-empty and all files are doc-only. */
export function decideFull(files) {
  const list = files.map((f) => f.trim()).filter((f) => f !== "");
  if (list.length === 0) return true;
  return !list.every(isDocOnly);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => (input += c));
  process.stdin.on("end", () => {
    console.log(String(decideFull(input.split(/\r?\n/))));
  });
}
