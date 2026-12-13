#!/usr/bin/env node
// Architecture ratchet (ADR 0019): one entry, headers, tests, duplicate lists, blocks, and the four standard tool
// checks (layers, clones, dead code, complexity: scripts/arch/tools.mjs). One module per rule in scripts/arch/.
// A violation that is not in scripts/arch-baseline.json fails the run (exit 1). The baseline may only shrink.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { finish, keyOf, printViolations, readBaseline, tsFiles } from "./arch/core.mjs";
import { countHeaderless } from "./arch/headers.mjs";
import { ENTRY_GUARDS, ENTRY_RULE, scanEntries } from "./arch/entry.mjs";
import { scanTests } from "./arch/tests.mjs";
import { scanBlockTests } from "./arch/block-tests.mjs";
import { dupKey, scanDupLists } from "./arch/dup-lists.mjs";
import { runTools } from "./arch/tools.mjs";

export { ENTRY_GUARDS, ENTRY_RULE, keyOf, readBaseline };

/**
 * Scan `<root>/src/**\/*.ts` for the one-entry rule. Returns [{rule, file, line, import}] with `file` relative to root,
 * with "/" separators.
 */
export function scan(root = ".") {
  return scanEntries(root, tsFiles(root, "src"));
}

const here = path.dirname(fileURLToPath(import.meta.url));

function main() {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(here, "..");
  const file = readBaseline(path.join(here, "arch-baseline.json"));
  let fresh = printViolations(scan(root), file.entries);
  const headerless = countHeaderless(root);
  console.log(`files without a header in src: ${headerless} (baseline ${file.headerless ?? 0})`);
  if (headerless > (file.headerless ?? 0)) {
    console.error(`arch-scan: ${headerless} files without a header, baseline allows ${file.headerless ?? 0}`);
    fresh += headerless - (file.headerless ?? 0);
  }
  const found = scanTests(root);
  for (const [label, list, known] of [
    ["duplicate rule list pairs", scanDupLists(root).pairs.map(dupKey), file.dupLists ?? []],
    ["blocks without a test that names them", scanBlockTests(root).names, file.blocksWithoutTest ?? []],
    ["test files that read the repo's own .claude/", found.claude, file.testsReadClaude ?? []],
    ["test files that make a temp folder and never remove it", found.tmp, file.testsLeakTemp ?? []],
    ["test files that read the repo's own docs/metrics/", found.metrics, file.testsReadMetrics ?? []],
  ]) {
    console.log(`${label}: ${list.length} (baseline ${known.length})`);
    const fixed = known.filter((f) => !list.includes(f));
    if (fixed.length > 0) console.log(`arch-scan: remove the fixed files from scripts/arch-baseline.json: ${fixed.join(", ")}`);
    for (const f of list.filter((x) => !known.includes(x))) {
      console.error(`new ${label}: ${f}`);
      fresh++;
    }
  }
  for (const t of runTools(root)) {
    console.log(`tool check ${t.script}: ${t.status}${t.status === "not set up" ? "" : ` (known findings ${t.known})`}`);
    if (t.status !== "fails") continue;
    console.error(`tool check ${t.script} fails (${t.label}):\n${t.tail}`);
    fresh++;
  }
  finish(fresh);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
