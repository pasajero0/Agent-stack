/** The two cleanups of the hidden check at a story command: copies of dead processes, and stores of stories that ended done. */
import { readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyOwner, projectKey, storeDir, storeRoot } from "../checks/hidden-paths.js";
import { runFolder } from "../journal/run-folder.js";
import { pidAlive } from "../utils/pid-alive.js";
import { readState, STATE_FILE } from "./state.js";
import { readStoryState } from "./story-state.js";

function namesIn(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function removeFolder(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch {
    // A folder that cannot be removed is left.
  }
}

/** Removes each copy folder of this project whose process is not alive, for every plan run. Never throws. */
export function removeDeadCopies(dir: string): void {
  try {
    const key = projectKey(dir);
    const tmp = tmpdir();
    for (const name of namesIn(tmp)) {
      const owner = copyOwner(name);
      if (owner !== null && owner.key === key && !pidAlive(owner.pid)) removeFolder(join(tmp, name));
    }
  } catch {
    // Never throws.
  }
}

/** A story ended done: it is readable, its last run is an end run, and the state of that run says `done`. */
function endedDone(dir: string, plan: string): boolean {
  const read = readStoryState(dir, plan);
  if (!("state" in read)) return false;
  const last = read.state.runs.at(-1);
  if (last === undefined || last.kind !== "end") return false;
  const run = readState(join(runFolder(dir, last.id), STATE_FILE), last.id);
  return "state" in run && run.state.status === "done";
}

/** Removes the store of each plan run of this project whose story ended done. Never throws. */
export function removeDoneStores(dir: string, home: string): void {
  try {
    const key = projectKey(dir);
    for (const plan of namesIn(storeRoot(home, key))) {
      if (endedDone(dir, plan)) removeFolder(storeDir(home, key, plan));
    }
  } catch {
    // Never throws.
  }
}
