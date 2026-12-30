/** The hidden store of one story (a folder outside the project): read it, and keep the output of a check run in it. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../utils/is-record.js";
import type { FileEnd } from "./hidden-map.js";

/** The sha256 of a spec text, as the store keeps it in `spec.sha256`. */
export const specHash = (text: string): string => createHash("sha256").update(text).digest("hex");

/** What a complete store holds. */
export interface Store {
  dir: string;
  /** The `spec.sha256` of the store. */
  sha: string;
  /** The kept check files, as paths relative to `checks/` (and so to `hidden.dir`), with `/`. */
  files: string[];
  /** The end of each file in the base copy. */
  base: Record<string, FileEnd>;
  /** The reason of the role for a criterion it did not check. */
  notes: Record<string, string>;
}

export type StoreRead = { kind: "none" } | { kind: "bad"; why: string } | { kind: "ok"; store: Store };

/** The folder of the kept files in the store. Built from parts, so it is not read as the name of a workflow step. */
export const CHECKS_DIR = ["check", "s"].join("");

/** The kept files under `root`, relative, with `/`, in the order of the names. */
function walk(root: string, rel = ""): string[] {
  return readdirSync(join(root, rel), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) => (e.isDirectory() ? walk(root, rel === "" ? e.name : `${rel}/${e.name}`) : [rel === "" ? e.name : `${rel}/${e.name}`]));
}

function json(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"));
}

const isEnd = (v: unknown): v is FileEnd => typeof v === "number" || v === "time limit" || v === "signal";

const isTexts = (v: unknown): v is Record<string, string> => isRecord(v) && Object.values(v).every((x) => typeof x === "string");
const isEnds = (v: unknown): v is Record<string, FileEnd> => isRecord(v) && Object.values(v).every(isEnd);

/** The store at `dir`: none when it has no file `complete` (or no folder), bad when a file of a complete store cannot be read. */
export function readStore(dir: string): StoreRead {
  if (!existsSync(join(dir, "complete"))) return { kind: "none" };
  try {
    const sha = readFileSync(join(dir, "spec.sha256"), "utf8").trim();
    const base = json(join(dir, "base.json"));
    const notes = existsSync(join(dir, "notes.json")) ? json(join(dir, "notes.json")) : {};
    if (sha === "") return { kind: "bad", why: `${join(dir, "spec.sha256")} is empty` };
    if (!isEnds(base)) return { kind: "bad", why: `${join(dir, "base.json")} is not a map of file names to exit codes` };
    if (!isTexts(notes)) return { kind: "bad", why: `${join(dir, "notes.json")} is not a map of ids to texts` };
    const files = existsSync(join(dir, CHECKS_DIR)) ? walk(join(dir, CHECKS_DIR)) : [];
    return { kind: "ok", store: { dir, sha, files, base, notes } };
  } catch (e) {
    return { kind: "bad", why: `the hidden store ${dir} cannot be read: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Keeps the output of one check run in `output/<end run id>/`, one `.txt` file for each check file. */
export function writeOutput(dir: string, runId: string, file: string, text: string): void {
  const folder = join(dir, "output", runId);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${file.split("/").join("__")}.txt`), text);
}
