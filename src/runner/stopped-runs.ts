/** Finds the run that a human can go on with: not done, on this branch, with HEAD where the run left it. */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { WORKFLOW_RUNS_DIR, runFolder } from "../journal/run-folder.js";
import { readState, STATE_FILE } from "./state.js";

/** The id of the newest run of the runner that is not done, was on `branch` and left HEAD at `head`; null when there is none. */
export function stoppedRun(dir: string, branch: string | null, head: string): string | null {
  let ids: string[];
  try {
    ids = readdirSync(join(dir, WORKFLOW_RUNS_DIR));
  } catch {
    return null;
  }
  const open = ids.sort().reverse().filter((id) => {
    const read = readState(join(runFolder(dir, id), STATE_FILE), id);
    return "state" in read && read.state.status !== "done" && read.state.branch === branch && read.state.lastCommit === head;
  });
  return open[0] ?? null;
}
