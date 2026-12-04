/**
 * Q1: the implement role's Bash permission for `commands.testFile`: test file paths only, never a folder.
 * The full test command is not offered to the implement role.
 */

/** The commands these permissions are built from (a part of `CallCommands`). */
export interface TestFileCommands {
  testFile?: string;
  testGlobs?: string[];
}

/**
 * The patterns a test file argument may match: each test glob, with `.*` added when its last part has no
 * extension (`tests/*` becomes `tests/*.*`), so a folder such as `tests/run` never matches.
 */
export function testFilePatterns(globs: string[] | undefined): string[] {
  const out = (globs ?? [])
    .map((g) => g.trim())
    .filter((g) => g !== "")
    .map((g) => (g.endsWith("*") && !(g.split("/").pop() ?? "").includes(".") ? `${g}.*` : g));
  return [...new Set(out)];
}

/** implement's `--allowedTools` entries for `commands.testFile`: one per test glob, none without globs. */
export function testFileEntries(c: TestFileCommands): string[] {
  const testFile = c.testFile?.trim() ?? "";
  if (!testFile) return [];
  // Each pattern twice: the file alone, and the file with a `-t "<test name>"` filter after it.
  return testFilePatterns(c.testGlobs).flatMap((p) => [`Bash(${testFile} ${p})`, `Bash(${testFile} ${p} -t *)`]);
}

/** The test-file permission in words, for the implement prompt; empty when there is no entry. */
export function testFileLines(c: TestFileCommands): string[] {
  if (testFileEntries(c).length === 0) return [];
  const patterns = testFilePatterns(c.testGlobs).map((p) => `\`${p}\``).join(", ");
  const cmd = c.testFile?.trim() ?? "";
  return [`- \`${cmd} <file>\` (only test files: ${patterns})`, `- \`${cmd} <file> -t "<test name>"\` (the same files, one test by name)`];
}
