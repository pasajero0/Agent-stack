/** The checks of the base files of the planted list. They read the base files and call git in the real repository. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isRecord } from "../utils/is-record.js";
import type { PlantedEntry } from "./list.js";
import { addedLines, countOf, lineSpan } from "./place.js";

/** One base file `<planted.bases>/<id>.json`. */
interface BaseFile {
  id: string;
  commit: string;
  task: string;
  verify: string;
  report: string;
}

const COMMIT_FORM = /^[0-9a-f]{7,64}$/i;

/** The output of `git <args>` in `cwd`, or undefined when git fails. */
function git(cwd: string, args: string[]): string | undefined {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
}

/** The base file of `id` in `dir`, or undefined when it is missing or invalid. */
export function readBase(dir: string, id: string): BaseFile | undefined {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(resolve(dir, `${id}.json`), "utf8"));
  } catch {
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  const { id: fileId, commit, task, verify, report } = value;
  if (typeof fileId !== "string" || typeof commit !== "string" || typeof task !== "string" || typeof verify !== "string" || typeof report !== "string") {
    return undefined;
  }
  return { id: fileId, commit, task, verify, report };
}

/** The problems of one entry against its base commit. A line names the base, the defect and the file, never a text. */
function entryProblems(repo: string, base: BaseFile, e: PlantedEntry): string[] {
  const where = `base ${base.id}, defect ${e.id}, file ${e.file}`;
  const text = git(repo, ["show", `${base.commit}:${e.file}`]);
  if (text === undefined) return [`${where}: the file is not in the base commit`];
  const problems: string[] = [];
  const n = countOf(text, e.find);
  if (n !== 1) problems.push(`${where}: find is in the file ${n} times at the base commit, not once`);
  const span = lineSpan(text, e.find);
  if (n === 1 && span) {
    const diff = git(repo, ["diff", "-U0", `${base.commit}^`, base.commit, "--", e.file]);
    if (diff === undefined) problems.push(`${where}: the diff of the base commit cannot be read`);
    else {
      const added = addedLines(diff);
      for (let l = span.first; l <= span.last; l++) {
        if (!added.has(l)) {
          problems.push(`${where}: find is in lines that the base commit did not add`);
          break;
        }
      }
    }
  }
  return problems;
}

/**
 * One line for each problem of the bases of `entries`: a base file that is missing or invalid, a base id that is not its file name,
 * a commit that no local branch and no tag reaches, a `find` that is not once in its file or not in the added lines, and a
 * `bases` folder that git does not ignore. `bases` is relative to `repo`, or absolute.
 */
export function baseProblems(entries: PlantedEntry[], bases: string, repo: string): string[] {
  const dir = resolve(repo, bases);
  const problems: string[] = [];
  if (git(repo, ["check-ignore", "-q", "--", dir]) === undefined) problems.push("the planted.bases folder is not ignored by git");
  const ids = [...new Set(entries.map((e) => e.base))];
  for (const id of ids) {
    const base = readBase(dir, id);
    if (!base || !COMMIT_FORM.test(base.commit)) {
      problems.push(`base ${id}: the base file is missing or invalid`);
      continue;
    }
    if (base.id !== id) {
      problems.push(`base ${id}: the id in the base file is not its file name`);
      continue;
    }
    const reach = git(repo, ["for-each-ref", "--contains", base.commit, "refs/heads", "refs/tags"]);
    if (reach === undefined || reach.trim() === "") {
      problems.push(`base ${id}: the commit is reached by no local branch and no tag`);
      continue;
    }
    for (const e of entries) if (e.base === id) problems.push(...entryProblems(repo, base, e));
  }
  return problems;
}
