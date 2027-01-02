/** The real run of the step `evidence`: a result copy at HEAD, `commands.build`, then the Show command. The copy goes on every end. */
import { makeCopy, removeCopy } from "../adapters/git/temp-copy.js";
import type { Run, StepResult } from "../runner/types.js";
import { projectKey } from "./hidden-paths.js";
import { addCopyWall, dropCopyWall, prepareStop, runIn } from "./hidden-result.js";
import type { CheckRun } from "./run-check.js";

/** What the real run saw. `show` is null when the Show command did not start (a red build or a build over its limit). */
export type RealRun = { aborted: true } | { aborted: false; build: CheckRun | null; show: CheckRun | null; seconds: number; head: string };

/** The prefix of the copy folders of a project: a test finds the copies of its own project by it. */
const evidencePrefix = (dir: string, pid: number = process.pid): string => `agent-stack-evidence-${projectKey(dir)}-${pid}-`;

/** Runs `prepare` (when set), `build` (when set) and then `show` in a new copy of the project at HEAD; the copy is removed at every end. A red or interrupted `prepare` is a stop. */
export async function realRun(run: Run, show: string, build: string | undefined, prepare: string): Promise<RealRun | { stop: StepResult }> {
  const copy = makeCopy(run.job.projectDir, evidencePrefix(run.job.projectDir));
  try {
    addCopyWall(run, copy.repo);
    const prepared = await prepareStop(run, copy.repo, prepare, { where: "result copy", step: "evidence" });
    if (prepared !== null) return { stop: prepared };
    let built: CheckRun | null = null;
    if (build !== undefined) {
      built = await runIn(run, copy.repo, build);
      if (built.aborted === true) return { aborted: true };
      if (built.exit !== 0 || built.timedOut === true) return { aborted: false, build: built, show: null, seconds: 0, head: copy.head };
    }
    const start = Date.now();
    const shown = await runIn(run, copy.repo, show);
    if (shown.aborted === true) return { aborted: true };
    return { aborted: false, build: built, show: shown, seconds: Math.round((Date.now() - start) / 1000), head: copy.head };
  } finally {
    dropCopyWall(run, copy.repo);
    removeCopy(copy);
  }
}
