/** Which files still depend on the folders src/run or tests/run (driverout1 AC-3): the text of every import, mock and URL. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const TEMP_TREE = "text of a temp tree";

/** Specifiers that are not imports: a test writes them as the text of a file in a temp folder. */
export const FIXTURE_TEXTS: Record<string, { specifiers: string[]; reason: string }> = {
  "tests/arch/deps-rules.test.ts": { specifiers: ["../run/core/g/r.js"], reason: TEMP_TREE },
  "tests/arch/driverout1-process.test.ts": { specifiers: ["../run/core/rules/r.js"], reason: TEMP_TREE },
  "tests/arch/old-scanners.test.ts": { specifiers: ["../run/y.js", "../run/z.js", "../run/q.js", "../run/w.js"], reason: TEMP_TREE },
  "tests/arch/driverout1-b-store.test.ts": {
    specifiers: ["../../src/run/a.js", "../../src/run/b.js", "../../src/run/c.js", "../../src/run/d.js", "../../src/run/e.js", "../run/store.js", "../run/y.js"],
    reason: TEMP_TREE,
  },
};

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bvi\.(?:mock|doMock|importActual)(?:<[^()]*(?:\([^()]*\))?[^()]*>)?\(\s*|\bnew\s+URL\(\s*)(["'`])([^"'`\n]+)\1/g;

function filesUnder(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true })
    .filter((e) => e.name !== "node_modules")
    .flatMap((e) => filesUnder(join(path, e.name)));
}

/** A relative specifier is resolved from the file; one that starts at `src/` or `tests/`, from the root. */
function underRun(root: string, file: string, specifier: string): boolean {
  if (!/^(?:\.|src\/|tests\/)/.test(specifier)) return false;
  const target = specifier.startsWith(".") ? resolve(dirname(file), specifier) : resolve(root, specifier);
  return ["src/run", "tests/run"].some((dir) => target === join(root, dir) || target.startsWith(join(root, dir) + sep));
}

/** Sorted `<file>:<line>: <specifier>` for the files under each path (relative to `root`); a path that is not there throws. */
export function runImports(paths: string[], root: string = REPO): string[] {
  const top = resolve(root);
  const found: string[] = [];
  for (const file of paths.flatMap((p) => filesUnder(resolve(top, p)))) {
    const name = relative(top, file).split(sep).join("/");
    if (name.startsWith("tests/fixtures/")) continue;
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(SPECIFIER)) {
      const specifier = match[2]!;
      if (!underRun(top, file, specifier) || FIXTURE_TEXTS[name]?.specifiers.includes(specifier)) continue;
      found.push(`${name}:${text.slice(0, match.index).split("\n").length}: ${specifier}`);
    }
  }
  return found.sort();
}
