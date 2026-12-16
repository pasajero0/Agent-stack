/** What a role may write: the kind of each changed file against `writes` in the roles file, then the rules against the base. */
import { taskDiffPaths } from "../../run/adapters/git/git.js";
import { isTestFile } from "../../run/blocks/check/frozen-config.js";
import { named } from "../../run/blocks/check/frozen-manifest.js";
import { WRITE, type WriteWord } from "../switchboard/words.js";
import { configChanges } from "./configs.js";
import { putBack } from "./deletions.js";
import { oldTestChanges } from "./old-tests.js";
import type { Run, StepResult } from "./types.js";

/** A stop (or none) and the notes that this check made first. */
export interface Checked {
  stop: StepResult | null;
  /** Not yet in `run.warnings`: they are added there by `fresh`. */
  warnings: string[];
}

/** The word of `writes` a file needs: a test needs new-tests, `*.md` and `docs/` need docs (case ignored), all the rest needs code. */
export function wordOf(testGlobs: string[], path: string): WriteWord {
  if (isTestFile(testGlobs, path)) return WRITE.tests;
  const lower = path.toLowerCase();
  return lower.endsWith(".md") || lower.startsWith("docs/") ? WRITE.docs : WRITE.code;
}

/** The rules against the base: old tests (stop `old-test`), then check configs and manifests (stop `blocked`). */
function againstBase(run: Run): Checked {
  const { projectDir: dir } = run.job;
  const diff = taskDiffPaths(dir, run.base);
  const tests = oldTestChanges(dir, run.base, run.config.testGlobs, diff);
  if (tests.length > 0) return { stop: { outcome: "old-test", reason: tests.join("\n") }, warnings: [] };
  const configs = configChanges(dir, run.base, run.config.testGlobs, diff);
  const stop: StepResult | null = configs.stops.length > 0 ? { outcome: "blocked", reason: configs.stops.join("\n") } : null;
  return { stop, warnings: configs.warnings };
}

/** The files of this call that need a word the role does not have, as `path (word)`. */
function notAllowed(run: Run, role: string, wrote: string[]): StepResult | null {
  const allowed = run.roles.get(role)?.writes ?? [];
  const wrong = wrote.filter((p) => !allowed.includes(wordOf(run.config.testGlobs, p)));
  if (wrong.length === 0) return null;
  const list = wrong.map((p) => `${named(p)} (${wordOf(run.config.testGlobs, p)})`).join(", ");
  return { outcome: "blocked", reason: `the role "${role}" may write ${allowed.join(", ")} (${run.boardFiles.roles}), but it changed files of another kind: ${list}` };
}

/**
 * After a call of any role; `wrote` is what changed during the call. A role that may write nothing must change nothing.
 * For a role that may write, the rules of old tests come before the kind of the files.
 */
export function afterRole(run: Run, role: string, wrote: string[], before: string): Checked {
  if ((run.roles.get(role)?.writes.length ?? 0) === 0) {
    const reason = `the role "${role}" may write nothing (${run.boardFiles.roles}), but these files changed during its call: ${wrote.join(", ")}`;
    return { stop: wrote.length === 0 ? null : { outcome: "blocked", reason }, warnings: [] };
  }
  // A file that the call deleted is back before the rest is checked, so it is no longer among what the role changed.
  const put = putBack(run.job.projectDir, { base: run.base, before, testGlobs: run.config.testGlobs, role, wrote });
  if (put.failure !== null) return { stop: { outcome: "blocked", reason: put.failure }, warnings: put.warnings };
  const base = againstBase(run);
  const warnings = [...base.warnings, ...put.warnings];
  if (base.stop?.outcome === "old-test") return { stop: base.stop, warnings };
  return { stop: notAllowed(run, role, wrote.filter((p) => !put.back.includes(p))) ?? base.stop, warnings };
}

/** At the start of the commit step, and before the answer of a pipeline with no commit step: a command may have changed what no role did. */
export function beforeCommit(run: Run): Checked {
  return againstBase(run);
}

/** The `warnings` key of a step result, only when there is a note. */
export const noted = (notes: string[]): { warnings?: string[] } => (notes.length > 0 ? { warnings: notes } : {});

/** The notes that are new to this run: they are kept for the final answer, and returned for the journal line of the step. */
export function fresh(run: Run, warnings: string[]): string[] {
  const added = [...new Set(warnings)].filter((w) => !run.warnings.includes(w));
  run.warnings.push(...added);
  return added;
}
