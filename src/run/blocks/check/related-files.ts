/**
 * Q1: what the related check runs. `commands.related` is given only the test files that import a changed source file
 * directly. Given the source files, a runner follows the module graph, and a core file then pulls in almost every slow
 * test (#133). Direct means a static import, re-export or require of a relative path in a JS or TS file. Package names
 * and dynamic imports are not followed. For a shell script (`.sh`) the related tests are the test files whose text
 * contains its file name. With another language or path aliases the command is given the changed source
 * files instead (`cannotAnalyse`).
 */
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { dashSafe, shellQuote } from "./checks.js";
import { RunError } from "../../core/rules/errors.js";
import { git } from "../../adapters/git/git.js";
import { isTestFile } from "./frozen.js";

/** Q1: the code files that can have a related test; a document or a config file has none. */
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|py|go|rs|rb|java|kt|swift|php|cs|sh)$/;

/** Q1: a config file (`vitest.config.ts`): a test runner reruns every test when it changes, so it is not related. */
const CONFIG_FILE = /(?:^|\/)[^/]+\.config\.[^/.]+$/;

/** The files whose imports are read. */
const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

/** A shell script: its related tests are the test files that name it, not those that import it. */
export const SHELL_FILE = /\.sh$/;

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

/** The tracked and untracked files of the repository. */
function repoFiles(dir: string): string[] {
  const listed = git(dir, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  // A silent empty list would skip the check, so a git that fails stops the step.
  if (!listed.ok) throw new RunError(`git ls-files failed: ${listed.stderr.trim()}`, 1);
  return [...new Set(listed.stdout.split("\0"))];
}

/** A JSON string (kept), else what tsconfig allows on top of JSON: first comments, then trailing commas. */
const COMMENT = /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const TRAILING_COMMA = /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The config file a relative `extends` means: `<path>.json`, or `<path>/tsconfig.json` when there is no such file. */
function extended(dir: string, path: string): string {
  if (path.endsWith(".json")) return path;
  return existsSync(join(dir, `${path}.json`)) ? `${path}.json` : posix.join(path, "tsconfig.json");
}

/**
 * Why the config `file`, or one it extends by a relative path, may hold path aliases; null when it does not. A missing
 * file holds none. A package name in `extends`, or an entry that is not a string, is not followed. It does not throw:
 * a config that cannot be read, or has an unexpected shape, is a reason.
 */
function aliasesIn(dir: string, file: string, seen: Set<string>): string | null {
  if (seen.has(file)) return null;
  seen.add(file);
  let config: unknown;
  try {
    const body = readFileSync(join(dir, file), "utf8").replace(/^\uFEFF/, "");
    config = JSON.parse(body.replace(COMMENT, "$1").replace(TRAILING_COMMA, "$1"));
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : `${file} cannot be read`;
  }
  const unexpected = `${file} has an unexpected shape`;
  if (!isObject(config)) return unexpected;
  const { compilerOptions = {}, extends: bases = [] } = config;
  if (!isObject(compilerOptions) || !(typeof bases === "string" || Array.isArray(bases))) return unexpected;
  if (compilerOptions.paths !== undefined) return `${file} sets compilerOptions.paths`;
  for (const base of [bases].flat()) {
    if (typeof base !== "string" || !base.startsWith(".")) continue;
    const why = aliasesIn(dir, extended(dir, posix.join(posix.dirname(file), base)), seen);
    if (why !== null) return why;
  }
  return null;
}

/**
 * Why `directImporters` cannot be trusted for these `sources`; null when it can. It reads only relative imports in JS
 * and TS, so another language or a path alias would hide an importer. Every tsconfig.json and jsconfig.json counts,
 * also that of a package inside the repository.
 */
export function cannotAnalyse(dir: string, sources: string[]): string | null {
  const other = sources.find((p) => !SCRIPT_FILE.test(p) && !SHELL_FILE.test(p));
  if (other !== undefined) return `${other} is not JavaScript or TypeScript`;
  // Path aliases hide only an import; a shell script is found by name.
  if (!sources.some((p) => SCRIPT_FILE.test(p))) return null;
  const seen = new Set<string>();
  for (const file of repoFiles(dir).filter((p) => /(?:^|\/)[jt]sconfig\.json$/.test(p))) {
    const why = aliasesIn(dir, file, seen);
    if (why !== null) return why;
  }
  return null;
}

/**
 * The test files (tracked or untracked, under `testGlobs`) that import one of `sources` directly. A file that another
 * test file imports is a helper and is left out: a runner given a helper runs every test that imports it.
 */
export function directImporters(dir: string, sources: string[], testGlobs: string[]): string[] {
  const named = namingTests(dir, sources.filter((p) => SHELL_FILE.test(p)), testGlobs);
  return [...new Set([...named, ...importersOf(dir, sources.filter((p) => !SHELL_FILE.test(p)), testGlobs)])].sort();
}

/** The test files whose text contains the file name of one of the shell `scripts`. */
function namingTests(dir: string, scripts: string[], testGlobs: string[]): string[] {
  if (scripts.length === 0) return [];
  const patterns = scripts.map(namePattern);
  return testFilesWithImports(dir, testGlobs)
    .filter((t) => patterns.some((re) => re.test(t.body)))
    .map((t) => t.file)
    .sort();
}

/** A pattern for the file name of `path` in a text. A boundary on both sides: bash.sh is not inside guard-bash.sh. */
function namePattern(path: string): RegExp {
  const name = posix.basename(path).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w.-])${name}(?![\\w-])`);
}

/**
 * The files among `files` that some test reads: a test file imports it (relative import), or a test file's text names
 * it by its path or its file name (a path ends in its name, so the name rule covers both). Helpers count as tests
 * here, because a test that imports a helper runs its text.
 */
export function readByTests(projectDir: string, files: string[], testGlobs: string[]): string[] {
  if (files.length === 0) return [];
  const tests = testFilesWithImports(projectDir, testGlobs, true);
  return files.filter((f) => {
    const re = namePattern(f);
    return tests.some((t) => t.file !== f && (t.targets.includes(f) || re.test(t.body)));
  });
}

type TestFile = { file: string; body: string; targets: string[] };

/** The JS and TS test files under `testGlobs`, helpers left out unless `withHelpers`: a runner given a helper runs every test that imports it. */
function testFilesWithImports(dir: string, testGlobs: string[], withHelpers = false): TestFile[] {
  const tests = repoFiles(dir).filter((p) => SCRIPT_FILE.test(p) && isTestFile(testGlobs, p));
  const all = tests.map((file) => {
    let body = "";
    try {
      body = readFileSync(join(dir, file), "utf8");
    } catch {
      // deleted, still in the index
    }
    return { file, body, targets: [...body.matchAll(IMPORT)].flatMap((m) => targets(file, m[1] ?? "")) };
  });
  const helpers = new Set(all.flatMap((t) => t.targets.filter((p) => p !== t.file)));
  return withHelpers ? all : all.filter((t) => !helpers.has(t.file));
}

function importersOf(dir: string, sources: string[], testGlobs: string[]): string[] {
  if (sources.length === 0) return [];
  const wanted = new Set(sources);
  return testFilesWithImports(dir, testGlobs).filter((t) => t.targets.some((p) => wanted.has(p))).map((t) => t.file).sort();
}

/** `commands.related` with `{files}` replaced by the quoted files; "" when there is no related command or no file. */
export function relatedCommand(related: string | undefined, files: string[]): string {
  const cmd = related?.trim() ?? "";
  if (cmd === "" || files.length === 0) return "";
  return cmd.split("{files}").join(files.map((f) => shellQuote(dashSafe(f))).join(" "));
}
