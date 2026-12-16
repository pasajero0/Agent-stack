/**
 * Rule of deletion: a role does not delete or rename a file. After the call of a role that may write, the program puts each
 * ordinary file that the call deleted back, in the tree and in the index, and says so in a warning; the deletion is a human's,
 * at the end. The file comes from the tree right before the call, so the work of an earlier step of the task is not lost.
 * Old tests, check configs and a manifest that has its own stop keep that stop: nothing is put back for them. Only the files of
 * the call are judged, so a file that a `run` step removed (or that was gone before), and a file that this task made, are not
 * the concern of this rule.
 */
import { join } from "node:path";
import { existsOnRef, git } from "../../run/adapters/git/git.js";
import { isCheckConfig, isTestFile, kindOf } from "../../run/blocks/check/frozen-config.js";
import { isManifest, named } from "../../run/blocks/check/frozen-manifest.js";
import { configChanges, isMoreConfig } from "./configs.js";

/** A manifest is an ordinary file when the manifest rules make no stop for its deletion. */
function ordinary(dir: string, base: string, testGlobs: string[], path: string): boolean {
  if (isTestFile(testGlobs, path) || isCheckConfig(path) || isMoreConfig(path)) return false;
  return !isManifest(path) || configChanges(dir, base, testGlobs, [path]).stops.length === 0;
}

/** The files of the call that are at the base and gone now, and that no stricter rule owns. */
function deletedByRole(dir: string, base: string, testGlobs: string[], wrote: string[]): string[] {
  return wrote.filter((p) => ordinary(dir, base, testGlobs, p) && existsOnRef(dir, base, p) && kindOf(join(dir, p)) === "gone");
}

export interface PutBack {
  /** The files that are back. */
  back: string[];
  /** One note for each file that is back. */
  warnings: string[];
  /** Why a put-back failed; null when none did. */
  failure: string | null;
}

/** Puts the files that the call deleted back from `before`, the tree right before the call. */
export function putBack(dir: string, o: { base: string; before: string; testGlobs: string[]; role: string; wrote: string[] }): PutBack {
  const out: PutBack = { back: [], warnings: [], failure: null };
  for (const p of deletedByRole(dir, o.base, o.testGlobs, o.wrote)) {
    const r = git(dir, ["checkout", "-q", o.before, "--", `:(literal)${p}`]);
    if (!r.ok) {
      out.failure = `the role "${o.role}" deleted ${named(p)}, and it could not be put back: ${(r.stderr || r.stdout).trim()}`;
      return out;
    }
    out.back.push(p);
    out.warnings.push(`the role "${o.role}" deleted ${named(p)}: the file was put back; to delete it, a human does it at the end`);
  }
  return out;
}
