/** The copy of the switchboard that a run keeps, and the hash that says which settings the run had. */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BOARD_DIR, INDEX_FILE } from "../switchboard/index-file.js";
import { runFolder } from "./run-folder.js";
import type { Run } from "../runner/types.js";

const COMMANDS_FILE = "commands.json";

/** One file of the copy: its path in the run folder, and its bytes. */
interface Piece {
  path: string;
  bytes: Buffer;
}

/** The files in a fixed order: the index, the file of the workflows, the file of the roles, the file of the gates and the story file (when the index names them), then the commands of `gates.json`. */
function pieces(run: Run): Piece[] {
  const read = (name: string): Piece => ({ path: `switchboard/${name}`, bytes: readFileSync(join(run.job.projectDir, BOARD_DIR, name)) });
  const commands = JSON.stringify(Object.fromEntries(run.commands), null, 2) + "\n";
  const gates = run.boardFiles.gates === undefined ? [] : [read(run.boardFiles.gates)];
  const story = run.boardFiles.story === undefined ? [] : [read(run.boardFiles.story)];
  return [read(INDEX_FILE), read(run.boardFiles.workflows), read(run.boardFiles.roles), ...gates, ...story, { path: COMMANDS_FILE, bytes: Buffer.from(commands) }];
}

/** The sha256 of the path and the bytes of each file, in the order given. */
function hashOf(list: Piece[]): string {
  const sha = createHash("sha256");
  for (const p of list) sha.update(`${p.path}\0`).update(p.bytes).update("\0");
  return sha.digest("hex");
}

/** Writes the files of the switchboard into `switchboard/` of the run folder, and the commands beside that folder, so no name of the index can meet them. */
function write(folder: string, list: Piece[]): void {
  for (const p of list) {
    const path = join(folder, p.path);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, p.bytes);
  }
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Copies the switchboard into the run folder and sets `run.switchboard` to the hash. Never throws: a copy that cannot be written
 * is a warning, and so is a file that cannot be read (then the hash is not known).
 */
export function copySwitchboard(run: Run): void {
  let list: Piece[];
  try {
    list = pieces(run);
  } catch (e) {
    run.warnings.push(`the switchboard could not be read for the copy (${message(e)})`);
    return;
  }
  const first = run.switchboard;
  run.switchboard = hashOf(list);
  // A resume with other settings keeps the first copy, and writes the new one beside it.
  const changed = first !== null && first !== run.switchboard;
  const folder = runFolder(run.job.projectDir, run.job.task.id);
  try {
    write(changed ? join(folder, `resume-${run.switchboard.slice(0, 8)}`) : folder, list);
    if (changed) run.warnings.push(`the switchboard changed since the start of the run (${first.slice(0, 8)}, now ${run.switchboard.slice(0, 8)}); the first copy stays in switchboard/, the new one is in resume-${run.switchboard.slice(0, 8)}/`);
  } catch (e) {
    run.warnings.push(`the copy of the switchboard could not be written (${message(e)})`);
  }
}
