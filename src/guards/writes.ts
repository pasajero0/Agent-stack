/** What a role may write: the kind of each changed file against `writes` in the roles file, then the rules against the base. */
import { isTestFile } from "../run/blocks/check/frozen-config.js";
import { named } from "../run/blocks/check/frozen-manifest.js";
import { writesCode } from "../switchboard/rules.js";
import { WRITE, type WriteWord } from "../switchboard/words.js";
import { configChanges } from "./configs.js";
import { putBack } from "./deletions.js";
import { oldTestChanges } from "./old-tests.js";
import { taskPaths } from "./task-paths.js";
import type { Run, StepResult, Wrong } from "../runner/types.js";

/** A stop (or none) and the notes that this check made first. */
export interface Checked {
  stop: StepResult | null;
  /** Not yet in `run.warnings`: they are added there by `fresh`. */
  warnings: string[];
  /** The files of this call that were written against the rules (not for an old test: the rule against the base finds it again). */
  wrong?: string[];
}

/** The word of `writes` a file needs: a test needs new-tests, `*.md` and `docs/` need docs (case ignored), all the rest needs code. */
export function wordOf(testGlobs: string[], path: string): WriteWord {
  if (isTestFile(testGlobs, path)) return WRITE.tests;
  const lower = path.toLowerCase();
  return lower.endsWith(".md") || lower.startsWith("docs/") ? WRITE.docs : WRITE.code;
}

/** Does the step called `name` call a role that writes code or tests? A step that writes only docs does not. One rule for the end of a run and for a resume. */
export const stepWritesCode = (run: Run, name: string): boolean => writesCode(run.roles.get(run.workflow.steps.find((s) => s.step === name)?.role ?? ""));

/** The rules against the base: old tests (stop `old-test`), then check configs and manifests (stop `blocked`). */
function againstBase(run: Run): Checked {
  const { projectDir: dir } = run.job;
  const diff = taskPaths(dir, run.base);
  const tests = oldTestChanges(dir, run.base, { globs: run.config.testGlobs, allowed: run.allowedTests }, diff);
  if (tests.reasons.length > 0) return { stop: { outcome: "old-test", reason: tests.reasons.join("\n"), oldTests: tests.changed }, warnings: [] };
  const configs = configChanges(dir, run.base, run.config.testGlobs, diff);
  const stop: StepResult | null = configs.stops.length > 0 ? { outcome: "blocked", reason: configs.stops.join("\n") } : null;
  return { stop, warnings: configs.warnings };
}

/** The files of this call that need a word the role does not have, as `path (word)`. */
function notAllowed(run: Run, role: string, wrote: string[]): { stop: StepResult; wrong: string[] } | null {
  const allowed = run.roles.get(role)?.writes ?? [];
  const wrong = wrote.filter((p) => !allowed.includes(wordOf(run.config.testGlobs, p)));
  if (wrong.length === 0) return null;
  const list = wrong.map((p) => `${named(p)} (${wordOf(run.config.testGlobs, p)})`).join(", ");
  return { stop: { outcome: "blocked", reason: `the role "${role}" may write ${allowed.join(", ")} (${run.boardFiles.roles}), but it changed files of another kind: ${list}` }, wrong };
}

/**
 * After a call of any role; `wrote` is what changed during the call. A role that may write nothing must change nothing.
 * For a role that may write, the rules of old tests come before the kind of the files.
 */
export function afterRole(run: Run, role: string, wrote: string[], before: string): Checked {
  if ((run.roles.get(role)?.writes.length ?? 0) === 0) {
    const reason = `the role "${role}" may write nothing (${run.boardFiles.roles}), but these files changed during its call: ${wrote.join(", ")}`;
    return { stop: wrote.length === 0 ? null : { outcome: "blocked", reason }, warnings: [], wrong: wrote };
  }
  // A file that the call deleted is back before the rest is checked, so it is no longer among what the role changed.
  const put = putBack(run.job.projectDir, { base: run.base, before, testGlobs: run.config.testGlobs, role, wrote });
  if (put.failure !== null) return { stop: { outcome: "blocked", reason: put.failure }, warnings: put.warnings };
  const base = againstBase(run);
  const warnings = [...base.warnings, ...put.warnings];
  if (base.stop?.outcome === "old-test") return { stop: base.stop, warnings };
  const left = wrote.filter((p) => !put.back.includes(p));
  const kind = notAllowed(run, role, left);
  if (kind !== null) return { stop: kind.stop, warnings, wrong: kind.wrong };
  return { stop: base.stop, warnings, wrong: base.stop === null ? [] : left };
}

/** The files of a stop of the write rules that a human puts back before a resume; null for no stop, for an old test, or for no file. */
export function wrongFiles(role: string, before: string, checked: Checked): Wrong | null {
  const { stop, wrong = [] } = checked;
  return stop === null || stop.outcome === "old-test" || wrong.length === 0 ? null : { role, before, paths: wrong };
}

/** At the start of the commit step, and before the answer of a workflow with no commit step: a command may have changed what no role did. */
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
