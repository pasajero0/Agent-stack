/**
 * Q1: what the related check runs. `commands.related` is given only the test files that import a changed source file
 * directly. Given the source files, a runner follows the module graph, and a core file then pulls in almost every slow
 * test (#133). Direct means a static import, re-export or require of a relative path in a JS or TS file. Path aliases,
 * package names, dynamic imports and other languages are not followed.
 */
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { dashSafe, shellQuote } from "../checks.js";
import { RunError } from "../errors.js";
import { git } from "../git.js";
import { isTestFile } from "./frozen.js";

/** Q1: the code files that can have a related test; a document or a config file has none. */
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|py|go|rs|rb|java|kt|swift|php|cs|sh)$/;

/** Q1: a config file (`vitest.config.ts`): a test runner reruns every test when it changes, so it is not related. */
const CONFIG_FILE = /(?:^|\/)[^/]+\.config\.[^/.]+$/;

/** The files whose imports are read. */
const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

/** The relative path of `from "…"`, `import "…"` or `require("…")`; `import("…")` does not match. */
const IMPORT = /(?:\bfrom\s*|\bimport\s*|\brequire\s*\(\s*)["'](\.\.?(?:\/[^"'\n]*)?)["']/g;

const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs", ".cts", ".cjs"];

/** TypeScript ESM imports the built name: `./a.js` is the source `a.ts`. */
const SOURCE_OF: Record<string, string[]> = { ".js": [".ts", ".tsx"], ".jsx": [".tsx"], ".mjs": [".mts"], ".cjs": [".cts"] };

/** The source files among `changed`: test files, documents and config files are left out. */
export function relatedSources(changed: string[], testGlobs: string[]): string[] {
  return changed.filter((p) => SOURCE_FILE.test(p) && !CONFIG_FILE.test(p) && !isTestFile(testGlobs, p));
}

/** The files an import of `spec` in the file `from` may mean, as repository paths. */
function targets(from: string, spec: string): string[] {
  const path = posix.join(posix.dirname(from), spec).replace(/\/$/, "");
  const ext = posix.extname(path);
  return [
    path,
    ...(SOURCE_OF[ext] ?? []).map((e) => path.slice(0, -ext.length) + e),
    ...EXTENSIONS.flatMap((e) => [path + e, posix.join(path, `index${e}`)]),
  ];
}

/**
 * The test files (tracked or untracked, under `testGlobs`) that import one of `sources` directly. A file that another
 * test file imports is a helper and is left out: a runner given a helper runs every test that imports it.
 */
export function directImporters(dir: string, sources: string[], testGlobs: string[]): string[] {
  const listed = git(dir, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  // A silent empty list would skip the check, so a git that fails stops the step.
  if (!listed.ok) throw new RunError(`git ls-files failed: ${listed.stderr.trim()}`, 1);
  const tests = [...new Set(listed.stdout.split("\0"))].filter((p) => SCRIPT_FILE.test(p) && isTestFile(testGlobs, p));
  const imports = tests.map((file) => {
    let body = "";
    try {
      body = readFileSync(join(dir, file), "utf8");
    } catch {
      // deleted, still in the index
    }
    return { file, targets: [...body.matchAll(IMPORT)].flatMap((m) => targets(file, m[1] ?? "")) };
  });
  const helpers = new Set(imports.flatMap((t) => t.targets.filter((p) => p !== t.file)));
  const wanted = new Set(sources);
  return imports.filter((t) => !helpers.has(t.file) && t.targets.some((p) => wanted.has(p))).map((t) => t.file).sort();
}

/** `commands.related` with `{files}` replaced by the quoted files; "" when there is no related command or no file. */
export function relatedCommand(related: string | undefined, files: string[]): string {
  const cmd = related?.trim() ?? "";
  if (cmd === "" || files.length === 0) return "";
  return cmd.split("{files}").join(files.map((f) => shellQuote(dashSafe(f))).join(" "));
}
