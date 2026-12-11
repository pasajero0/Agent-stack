/**
 * `agent-stack metrics archive <version>` (spec metrics1, AC-5, AC-9, AC-10, AC-14): packs the new run folders of
 * `.claude/tmp/runs/` into `docs/metrics/runs/runs-<version>.tgz`. Paths are replaced in a clean copy under
 * `os.tmpdir()`, and a hit refuses the archive. The runs folder is only read; live runs come from `collectStats`.
 */
import {
  lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { outOf } from "../../../utils/out-of.js";
import { run } from "../../../utils/shell.js";
import { collectStats } from "../stats/collect.js";
import { clean } from "../stats/format.js";
import { isRunId } from "../../core/run-file/store.js";
import { type CleanPaths, findHits, type HitKind, replacePaths } from "./clean.js";

/** m5. */
const ARCHIVE_VERSION = /^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$/;

/** The archive folder as printed (Contract): always with `/`. */
const SHOWN_DIR = "docs/metrics/runs";
const NOT_WRITTEN = "no archive written";

export interface ArchiveIo {
  projectDir?: string;
  out?: (line: string) => void;
  /** The folder the clean copy goes under; default `os.tmpdir()`. */
  tmpRoot?: string;
  /** The home folder; default `os.homedir()`. */
  home?: string;
  /** The tar program; default `tar` (m7). */
  tar?: string;
}

class Refused extends Error {
  constructor(readonly lines: string[]) {
    super(lines.join("\n"));
  }
}

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The path as given and by `realpath` (when it resolves). */
function bothForms(path: string): string[] {
  try {
    return [path, realpathSync(path)];
  } catch {
    return [path];
  }
}

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** The run ids that earlier archives hold: an entry path part that is a run id marks the run as held. */
async function heldRuns(tar: string, archiveDir: string): Promise<Set<string>> {
  let names: string[];
  try {
    names = readdirSync(archiveDir).filter((n) => n.endsWith(".tgz")).sort(byName);
  } catch {
    return new Set();
  }
  const held = new Set<string>();
  for (const name of names) {
    const r = await run(tar, ["-tzf", join(archiveDir, name)]);
    if (r.exitCode !== 0) throw new Refused([clean(`cannot list ${SHOWN_DIR}/${name}`)]);
    for (const entry of r.stdout.split("\n")) {
      for (const part of entry.split("/")) if (isRunId(part)) held.add(part);
    }
  }
  return held;
}

/** The new run folders: entries of the runs folder whose name is a run id and that no earlier archive holds. */
function newRunFolders(runsDir: string, held: Set<string>): string[] {
  let names: string[];
  try {
    names = readdirSync(runsDir);
  } catch {
    return [];
  }
  return names.filter((n) => isRunId(n) && !held.has(n)).sort(byName);
}

/** Every plain file under the new run folders, relative to the runs folder; a symlink or other entry refuses. */
function listFiles(runsDir: string, folders: string[]): string[] {
  const files: string[] = [];
  const bad: string[] = [];
  const walk = (rel: string): void => {
    const s = lstatSync(join(runsDir, rel));
    if (s.isFile()) files.push(rel);
    else if (s.isDirectory()) {
      for (const name of readdirSync(join(runsDir, rel)).sort(byName)) walk(`${rel}/${name}`);
    } else bad.push(rel);
  };
  for (const f of folders) walk(f);
  if (bad.length > 0) throw new Refused(bad.map((rel) => clean(`${rel}: not a file or folder`)));
  return files;
}

/** The owner flags for this tar (AC-5): bsdtar by default, GNU tar when `tar --version` names it. */
async function tarFlags(tar: string): Promise<{ args: string[]; env: Record<string, string> }> {
  const v = await run(tar, ["--version"]);
  if (v.stdout.includes("GNU tar")) return { args: ["--owner=0", "--group=0", "--numeric-owner"], env: {} };
  return { args: ["--uid", "0", "--gid", "0", "--uname", "", "--gname", ""], env: { COPYFILE_DISABLE: "1" } };
}

interface Hit {
  path: string;
  line: number;
  kind: HitKind;
}

/** Copies the files into `<root>/runs/`, replacing paths; returns the hits of the clean copy (AC-9). */
function copyClean(runsDir: string, files: string[], root: string, paths: CleanPaths): Hit[] {
  const hits: Hit[] = [];
  for (const rel of files) {
    const text = replacePaths(readFileSync(join(runsDir, rel), "utf8"), paths);
    const to = join(root, "runs", rel);
    mkdirSync(join(to, ".."), { recursive: true });
    writeFileSync(to, text);
    for (const h of findHits(text, { home: paths.home })) hits.push({ path: rel, ...h });
  }
  return hits.sort((a, b) => (a.path === b.path ? a.line - b.line : byName(a.path, b.path)));
}

async function archive(version: string, io: ArchiveIo, out: (line: string) => void): Promise<0 | 1> {
  // The version is checked before any path is built from it (Constraints).
  if (!ARCHIVE_VERSION.test(version)) throw new Refused(["version must look like 1.2.3 or 1.2.3-rc.1"]);
  const projectDir = io.projectDir ?? process.cwd();
  const tar = io.tar ?? "tar";
  const name = `runs-${version}.tgz`;
  const archiveDir = join(projectDir, "docs", "metrics", "runs");
  const target = join(archiveDir, name);
  const runsDir = join(projectDir, ".claude", "tmp", "runs");

  if (exists(target)) throw new Refused([`${SHOWN_DIR}/${name} exists; choose another version`]);
  const live = collectStats(projectDir, new Date()).runs.filter((r) => r.status === "running");
  if (live.length > 0) throw new Refused(live.map((r) => `run ${r.run.id} is live; archive it when it ends`));
  const folders = newRunFolders(runsDir, await heldRuns(tar, archiveDir));
  if (folders.length === 0) throw new Refused(["no new runs to archive"]);
  const files = listFiles(runsDir, folders);

  const home = io.home ?? homedir();
  const paths: CleanPaths = { repo: bothForms(projectDir), tmp: bothForms(tmpdir()), home: bothForms(home) };
  const root = mkdtempSync(join(io.tmpRoot ?? tmpdir(), "agent-stack-archive-"));
  const partial = `${target}.partial`;
  let renamed = false;
  try {
    // Every run folder is in the clean copy, also one with no files.
    for (const f of folders) mkdirSync(join(root, "runs", f), { recursive: true });
    const hits = copyClean(runsDir, files, root, paths);
    if (hits.length > 0) throw new Refused(hits.map((h) => clean(`archive refused: ${h.path}:${h.line}: ${h.kind}`)));

    const flags = await tarFlags(tar);
    mkdirSync(archiveDir, { recursive: true });
    const r = await run(tar, [...flags.args, "-czf", partial, "-C", root, "runs"], { env: flags.env });
    if (r.exitCode !== 0) throw new Refused([`tar failed: exit ${r.exitCode}`]);
    renameSync(partial, target);
    renamed = true;
  } finally {
    // The partial file only stays when it was renamed into place; the clean copy never stays.
    if (!renamed) rmSync(partial, { force: true });
    rmSync(root, { recursive: true, force: true });
  }
  out(`wrote ${SHOWN_DIR}/${name} (${folders.length} run folders)`);
  return 0;
}

/** Runs `metrics archive <version>`; on refusal prints its lines, then `no archive written`, and returns 1. */
export async function archiveRuns(version: string, io: ArchiveIo = {}): Promise<0 | 1> {
  const out = outOf(io);
  try {
    return await archive(version, io, out);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    for (const line of e.lines) out(line);
    out(NOT_WRITTEN);
    return 1;
  }
}
