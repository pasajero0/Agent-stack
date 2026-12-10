// File-header rule. Every src/**/*.ts file starts with a doc comment that says what the file is for.
import fs from "node:fs";
import path from "node:path";
import { walk } from "./core.mjs";

const HEADER = /^(?:#![^\n]*\n)?\s*(?:\/\/[^\n]*\n\s*)*\/\*\*([\s\S]*?)\*\//;

/**
 * The first sentence of the file header of a source text, or "" when there is none.
 * The header is a doc comment that stands before the first import, export or statement;
 * a comment on a function or a constant is not a file description.
 */
export function docLine(src) {
  const m = HEADER.exec(src);
  if (!m) return "";
  const text = m[1]
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\*?\s?/, ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const s = /^(.*?[.!?])(\s|$)/.exec(text);
  return (s ? s[1] : text).trim();
}

/** How many .ts files under src/ of the repo at `root` have no file header. */
export function countHeaderless(root = ".") {
  const srcDir = path.join(root, "src");
  if (!fs.existsSync(srcDir)) return 0;
  return walk(srcDir)
    .filter((f) => f.endsWith(".ts"))
    .filter((f) => docLine(fs.readFileSync(f, "utf8")) === "").length;
}
