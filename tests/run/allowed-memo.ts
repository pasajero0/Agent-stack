/**
 * Defects 133 and 134: the engine tests are slow because they spawn many processes. One heavy file spawned
 * `.claude/bin/allowed` 526 times, for a handful of different questions. The matcher's answer depends only on the
 * script, gates.json, the command and PATH, so one test file asks each question once and replays the answer.
 *
 * It replays only an exit 0 or 1 of the real, executable matcher. A stub script, a failed check and every other
 * command run for real.
 */
import type { SpawnSyncOptions, SpawnSyncReturns } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type SpawnSync = (cmd: string, args?: readonly string[], options?: SpawnSyncOptions) => SpawnSyncReturns<string | Buffer>;

/** The key of the question, or null when this call must run for real. */
function question(matcher: string, cmd: string, args?: readonly string[], options?: SpawnSyncOptions): string | null {
  const cwd = options?.cwd;
  if (typeof cwd !== "string" || options?.env !== undefined || args?.length !== 1) return null;
  if (cmd !== join(cwd, ".claude/bin/allowed")) return null;
  try {
    if ((statSync(cmd).mode & 0o100) === 0 || readFileSync(cmd, "utf8") !== matcher) return null;
    const gates = readFileSync(join(cwd, ".claude/gates.json"), "utf8");
    return JSON.stringify([args[0], gates, options?.encoding, process.env["PATH"]]);
  } catch {
    return null;
  }
}

/** `real` with a memo for the calls of the matcher whose text is `matcher`. */
export function memoAllowed(real: SpawnSync, matcher: string): SpawnSync {
  const answers = new Map<string, SpawnSyncReturns<string | Buffer>>();
  return (cmd, args, options) => {
    const key = question(matcher, cmd, args, options);
    const known = key === null ? undefined : answers.get(key);
    if (known) return { ...known };
    const result = real(cmd, args, options);
    if (key !== null && !result.error && (result.status === 0 || result.status === 1)) answers.set(key, result);
    return result;
  };
}
