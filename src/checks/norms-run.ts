/** Runs `.claude/bin/health` and keeps its whole output: `runCheck` keeps only the last lines, and a broken line may be above them. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCheck, type CheckWall } from "./run-check.js";
import { HEALTH_SCRIPT, type HealthRun } from "./norms.js";

export interface HealthOptions {
  timeoutMin: number;
  silentMin: number;
  signal?: AbortSignal | undefined;
  /** The value of AGENT_STACK_OWNER: what the script starts carries the mark of the run. */
  owner: string;
  /** The wall of the check: the output file then sits in the wall temp folder. */
  wall?: CheckWall;
}

/** The output goes through `tee` to a temp file; the exit code is that of the script, not of `tee`. */
export async function runHealth(dir: string, o: HealthOptions): Promise<HealthRun> {
  const folder = mkdtempSync(join(o.wall?.wall.tmp ?? tmpdir(), "agent-stack-norms-"));
  const file = join(folder, "out.txt");
  try {
    const cmd = `${HEALTH_SCRIPT} 2>&1 | tee '${file}'; exit "\${PIPESTATUS[0]}"`;
    const r = await runCheck(cmd, dir, o.timeoutMin * 60_000, o.signal, { AGENT_STACK_OWNER: o.owner }, undefined, o.silentMin * 60_000, o.wall);
    try {
      return { ...r, full: readFileSync(file, "utf8") };
    } catch {
      // No file: the tail is all there is.
      return r;
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
