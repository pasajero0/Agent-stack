// One paid child of the release check: its process group is in the result file while it works (AC-6). Built-ins only.
import { join } from "node:path";
import { runChild, state } from "../eval/child.mjs";
import { crashText } from "../eval/common.mjs";
import { ROOT, run, saveResult } from "./files.mjs";

/**
 * Runs `program args` in `cwd` as a paid child; `command` is the text that the result file shows. The child is
 * detached, so its pid is its process group.
 */
export async function runPaid(program, args, command, cwd) {
  const pending = runChild(program, args, cwd, { kind: "driver" });
  const pid = state.current?.child.pid ?? null;
  if (pid !== null) {
    run.result.child = { group: pid, command };
    saveResult();
  }
  const r = await pending;
  if (pid !== null) {
    run.result.child = null;
    saveResult();
  }
  return r;
}

/** The program that part story calls: `bin/cli.mjs` of the repository. */
export const CLI = join(ROOT, "bin", "cli.mjs");

/** The line that a program said about a stop of its own (`stop:`, `refused:` or `error:`), else null. */
function stopLine(r) {
  const all = `${r.stdout}\n${r.stderr}`.split("\n").map((l) => l.trim());
  return all.find((l) => /^(stop|refused|error):/.test(l)) ?? null;
}

/** The detail of a command that did not exit 0: its `stop:`, `refused:` or `error:` line, else the crash text (AC-15). */
export const failText = (r) => stopLine(r) ?? crashText(r);
