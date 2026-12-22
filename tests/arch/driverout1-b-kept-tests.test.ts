/** driverout1 task 8: the tests of code that stays are outside tests/run, so the removal deletes no coverage. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runImports } from "../helpers/run-imports.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));

/** Each source file of src/adapters and src/shared that tests/run tested on 22/12, with test files that import it now. */
const PAIRS: Record<string, string[]> = {
  "src/adapters/claude/args.ts": ["tests/adapters/q1-test-file.test.ts", "tests/adapters/skill-tool.test.ts", "tests/adapters/scout-call.test.ts"],
  "src/adapters/claude/call-result.ts": ["tests/adapters/network.test.ts"],
  "src/adapters/claude/claude.ts": ["tests/adapters/process-group.test.ts"],
  "src/adapters/claude/result.ts": ["tests/adapters/q1-tool-loop.test.ts", "tests/adapters/progress.test.ts"],
  "src/adapters/claude/stream-lines.ts": ["tests/adapters/progress.test.ts"],
  "src/adapters/git/git.ts": ["tests/adapters/task-ids.test.ts"],
  "src/adapters/load/load-source.ts": ["tests/adapters/load-guard.test.ts"],
  "src/adapters/process/keep-awake.ts": ["tests/adapters/keep-awake.test.ts"],
  "src/adapters/process/leftovers.ts": ["tests/adapters/leftovers-cleanup.test.ts"],
  "src/adapters/process/outer-sandbox.ts": ["tests/adapters/outer-sandbox.test.ts"],
  "src/adapters/process/proc-list.ts": ["tests/adapters/leftovers-read.test.ts"],
  "src/adapters/process/process-group.ts": ["tests/adapters/process-group.test.ts"],
  "src/adapters/process/process-watch.ts": ["tests/adapters/process-watch.test.ts"],
  "src/adapters/process/signals.ts": ["tests/helpers/signals-child.mjs", "tests/helpers/driver-hup.mjs"],
  "src/adapters/prompts/prompt-load.ts": ["tests/adapters/prompts.test.ts", "tests/adapters/prompts-data-tags.test.ts", "tests/adapters/workers-prompts.test.ts"],
  "src/shared/command.ts": ["tests/shared/command.test.ts"],
  "src/shared/errors.ts": ["tests/adapters/prompts.test.ts"],
  "src/shared/gates-raw.ts": ["tests/shared/gates-raw.test.ts"],
  "src/shared/routing-check.ts": ["tests/shared/routing-check.test.ts"],
  "src/shared/run-id.ts": ["tests/shared/run-id.test.ts"],
  "src/shared/skip-marks.ts": ["tests/shared/skip-marks.test.ts"],
  "src/shared/stage-pattern.ts": ["tests/claude/q1-gates-schema.test.ts"],
  "src/shared/tool-version.ts": ["tests/shared/tool-version.test.ts"],
};

/** The repo files that the relative specifiers of `test` point at. */
function imported(test: string): string[] {
  const file = resolve(REPO, test);
  const specifiers = readFileSync(file, "utf8").matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)["'](\.[^"'\n]+)["']/g);
  return [...specifiers].map((m) => resolve(dirname(file), m[1]!).replace(/\.js$/, ".ts"));
}

describe("driverout1: the tests of kept code are outside tests/run", () => {
  it("driverout1 AC-5: each source file of src/adapters and src/shared that tests/run tested on 22/12 has a test outside tests/run that imports it", () => {
    const missing = Object.entries(PAIRS).flatMap(([source, tests]) =>
      tests.filter((t) => !existsSync(resolve(REPO, t)) || !imported(t).includes(resolve(REPO, source))).map((t) => `${source} <- ${t}`),
    );
    expect(missing).toEqual([]);
  });

  it("driverout1 AC-3: tests/adapters, tests/shared, tests/helpers and tests/commands import nothing from src/run or tests/run", () => {
    expect(runImports(["tests/adapters", "tests/shared", "tests/helpers", "tests/commands"])).toEqual([]);
  });
});
