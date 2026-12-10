// Blocks-without-a-test rule (ADR 0019 section 4). A block is a guarded function of the Blocks section of CODEMAP.md
// or a shared block named in docs/architecture.md. A block that src/ names and no file under tests/ names is counted.
import fs from "node:fs";
import path from "node:path";
import { tsFiles } from "./core.mjs";
import { ENTRY_GUARDS } from "./entry.mjs";

/** The shared blocks named in docs/architecture.md; the guarded functions come from ENTRY_GUARDS. */
export const SHARED_BLOCKS = [
  "runCheckStep",
  "answerLoop",
  "boundedRole",
  "withTempIndex",
  "endRun",
  "readGatesRaw",
  "splitFileCommand",
  "coveredBy",
  "readByTests",
  "stripFrontmatter",
  "hasTaskCommit",
  "isTaskDone",
  "DEFER_LIMITS",
  "SIZES",
];

/** Every block name, sorted, without repeats. */
export const blockNames = () => [...new Set([...ENTRY_GUARDS.map((g) => g.fn), ...SHARED_BLOCKS])].sort();

const wordOf = (name) => new RegExp(`(^|[^A-Za-z0-9_$])${name.replace(/\$/g, "\\$")}([^A-Za-z0-9_$]|$)`);

/**
 * `{ count, names }`: the blocks that src/ names and no file under tests/ names. A name src/ never uses is no block.
 * `blocks` defaults to blockNames(); a test passes fake names, so its fixtures never name a real block.
 */
export function scanBlockTests(root = ".", blocks = blockNames()) {
  const read = (sub) => tsFiles(root, sub).map((f) => fs.readFileSync(path.join(root, f), "utf8"));
  const src = read("src");
  const tests = read("tests");
  const names = blocks.filter((n) => {
    const word = wordOf(n);
    return src.some((t) => word.test(t)) && !tests.some((t) => word.test(t));
  });
  return { count: names.length, names };
}
