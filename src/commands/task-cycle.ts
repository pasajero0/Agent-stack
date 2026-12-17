/**
 * `agent-stack task-cycle "<task text>"`: runs one task through a pipeline of the switchboard with Claude Code.
 * Thin: it connects task-cycle, the roles and the journal. It does not push, open a PR or ask anything.
 * Exit codes: 0 done, 3 stop (a human answers), 1 refused or aborted.
 */
import { join } from "node:path";
import { claudeRoles } from "../line/roles/call-role.js";
import { taskCycleLocked } from "../line/task-cycle/lock.js";
import { LINE_RUNS_DIR } from "../line/task-cycle/run-folder.js";
import { totalText } from "../line/task-cycle/journal.js";
import { STATE_FILE } from "../line/task-cycle/state.js";
import type { Deps, StepLine } from "../line/task-cycle/types.js";
import { newRunId } from "../run/core/run-file/store.js";
import { outOf } from "../utils/out-of.js";
import { ending, signalOf, stepText } from "./line-output.js";

export interface TaskCycleOptions {
  verify?: string;
  pipeline?: string;
  /** The run a human accepted; a pipeline with a gate starts only with it. */
  after?: string;
}

export interface TaskCycleIo {
  projectDir?: string;
  out?: (line: string) => void;
  /** Extra environment of the roles; tests give the fake `claude` here. */
  env?: Record<string, string>;
  /** Tests give their own signal; else SIGINT and SIGTERM abort. */
  signal?: AbortSignal;
  /** Tests give fakes of keep awake, the process list and the load source; else the real ones. */
  machine?: Pick<Deps, "keepAwake" | "processes" | "load" | "env">;
}

/** The one place the name of the default pipeline is written; cli.ts reads it from here. */
export const DEFAULT_PIPELINE = "task-cycle";

async function run(text: string, options: TaskCycleOptions, io: TaskCycleIo, out: (line: string) => void): Promise<0 | 1 | 3> {
  const projectDir = io.projectDir ?? process.cwd();
  const id = newRunId(new Date());
  const folder = join(LINE_RUNS_DIR, id);
  const roles = claudeRoles({ projectDir, runId: id, callsDir: join(projectDir, folder, "calls"), ...(io.env ? { env: io.env } : {}) });
  const own = signalOf(io.signal);
  try {
    const job = {
      projectDir,
      pipeline: options.pipeline ?? DEFAULT_PIPELINE,
      task: { id, text, verify: options.verify ?? "" },
      journal: join(projectDir, folder, "journal.jsonl"),
      stateFile: join(projectDir, folder, STATE_FILE),
      signal: own.signal,
      ...(options.after === undefined ? {} : { after: options.after }),
    };
    const seen: StepLine[] = [];
    const onStart = (warning: string): void => {
      out("NO GUARANTEES");
      out(`warning: ${warning}`);
    };
    const onStep = (l: StepLine): void => {
      seen.push(l);
      out(stepText(l));
    };
    const answer = await taskCycleLocked(job, { ...roles, ...io.machine, onStart, onStep });
    const end = ending(answer, join(folder, "journal.jsonl"), id);
    for (const l of end.lines) out(l);
    if (seen.length > 0) out(totalText(seen));
    return end.code;
  } finally {
    own.dispose();
  }
}

export async function taskCycleCommand(text: string, options: TaskCycleOptions, io: TaskCycleIo = {}): Promise<0 | 1 | 3> {
  const out = outOf(io);
  if (text.trim() === "") {
    out('refused: give the task text, for example: agent-stack task-cycle "fix the sum"');
    return 1;
  }
  try {
    return await run(text, options, io, out);
  } catch (e) {
    out(`error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
