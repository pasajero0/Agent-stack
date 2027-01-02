/**
 * One run of the runner as a command part: the roles, the job, the lines printed for each step and for the end. `start` is this
 * and a signal; `story` is this for each run of a story, with the facts a story adds to the job.
 */
import { join } from "node:path";
import type { WallIo } from "../adapters/process/wall.js";
import { SECRET_FOLDERS } from "../claude/sandbox.js";
import { claudeRoles } from "../roles/call-role.js";
import { runWorkflowLocked } from "../runner/lock.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
import { totalText } from "../journal/journal.js";
import { STATE_FILE } from "../runner/state.js";
import type { Answer, Deps, Job, StepLine } from "../runner/types.js";
import { ending, stepText } from "./line-output.js";

/** What the run is: the workflow, the text, the command that proves it, the id, and the facts only a program gives a job. */
export interface OneRun {
  workflow: string;
  text: string;
  verify: string;
  id: string;
  /** The run a human accepted; a workflow with a gate starts only with it. */
  after?: string | undefined;
  /** What a story gives a run: the commands it leaves out, and the commit from which a reader sees the work. */
  extra?: Pick<Job, "leaveOut" | "reviewBase" | "story">;
  /** The lines of the end of the run are not printed; the caller prints them (a story may leave out the `next:` lines). */
  holdEnd?: boolean;
}

/** Where and how it runs. The signal is made by the command, once, and given to each run. */
export interface RunIo {
  projectDir: string;
  out: (line: string) => void;
  signal: AbortSignal;
  /** Extra environment of the roles; tests give the fake `claude` here. */
  env?: Record<string, string> | undefined;
  /** Tests give fakes of keep awake, the process list and the load source; else the real ones. */
  machine?: Pick<Deps, "keepAwake" | "processes" | "load" | "env"> | undefined;
  /** The folder that holds the hidden stores (`hiddenHome` of the deps); default the home folder. */
  home?: string | undefined;
  /** Test seam of the wall: the home, platform, temp folder and environment it reads. */
  wall?: Partial<WallIo> | undefined;
}

/** How the run ended: the answer, the exit code, and the line of each step that ran. */
export interface Ran {
  answer: Answer;
  code: 0 | 1 | 3;
  steps: StepLine[];
  /** The lines of the end of the run and the total, printed already unless `holdEnd` was given. */
  lines: string[];
}

/** Runs one task through one workflow and prints what `agent-stack start` prints. */
export async function oneRun(what: OneRun, io: RunIo): Promise<Ran> {
  const { projectDir, out } = io;
  const folder = join(WORKFLOW_RUNS_DIR, what.id);
  const roles = claudeRoles({ projectDir, runId: what.id, callsDir: join(projectDir, folder, "calls"), ...(io.env ? { env: io.env } : {}) });
  const callRoleIn: Deps["callRoleIn"] = (dir, callsDir) => claudeRoles({ projectDir: dir, runId: what.id, callsDir, ...(io.env ? { env: io.env } : {}) }).callRole;
  const job: Job = {
    projectDir,
    workflow: what.workflow,
    task: { id: what.id, text: what.text, verify: what.verify },
    journal: join(projectDir, folder, "journal.jsonl"),
    stateFile: join(projectDir, folder, STATE_FILE),
    signal: io.signal,
    ...(what.after === undefined ? {} : { after: what.after }),
    ...what.extra,
  };
  const steps: StepLine[] = [];
  const onStart = (warning: string): void => {
    out("NO GUARANTEES");
    out(`warning: ${warning}`);
  };
  const onStep = (l: StepLine): void => {
    steps.push(l);
    out(stepText(l));
  };
  const answer = await runWorkflowLocked(job, { ...roles, callRoleIn, ...io.machine, ...(io.home === undefined ? {} : { hiddenHome: io.home }), wall: { secretFolders: SECRET_FOLDERS, ...io.wall }, onWall: out, onStart, onStep });
  const end = ending(answer, join(folder, "journal.jsonl"), what.id);
  const lines = [...end.lines, ...(steps.length > 0 ? [totalText(steps)] : [])];
  if (what.holdEnd !== true) for (const l of lines) out(l);
  return { answer, code: end.code, steps, lines };
}
