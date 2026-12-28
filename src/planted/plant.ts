/** Plants a defect in a file of the copy: the one place of `find` is replaced by `replace`. */
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { PlantedEntry } from "./list.js";
import { countOf } from "./place.js";

/** The text of the file of `e` inside `dir`; undefined when it is unreadable or its path leaves `dir`. */
export function fileText(dir: string, e: PlantedEntry): string | undefined {
  if (isAbsolute(e.file) || e.file.split(/[\\/]/).includes("..")) return undefined;
  try {
    return readFileSync(join(dir, e.file), "utf8");
  } catch {
    return undefined;
  }
}

/** True when `find` is exactly once in the file of `e`. */
export function findsOnce(dir: string, e: PlantedEntry): boolean {
  const text = fileText(dir, e);
  return text !== undefined && countOf(text, e.find) === 1;
}

/** Plants `e` in `dir`. False, and no write, when `find` is not exactly once. */
export function plant(dir: string, e: PlantedEntry): boolean {
  const text = fileText(dir, e);
  if (text === undefined || countOf(text, e.find) !== 1) return false;
  const at = text.indexOf(e.find);
  writeFileSync(join(dir, e.file), text.slice(0, at) + e.replace + text.slice(at + e.find.length));
  return true;
}
