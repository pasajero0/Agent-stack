/**
 * `agent-stack start <workflow> "<task text>"`: runs one task through the named workflow of the switchboard with Claude Code.
 * Thin: it connects the runner, the roles and the journal. It does not push, open a PR or ask anything.
 * Exit codes: 0 done, 3 stop (a human answers), 1 refused or aborted.
 */
import { join } from "node:path";
import { loadBoard } from "../switchboard/load.js";
import { START_EXAMPLE, unknownWorkflow } from "../switchboard/suggest.js";
import { claudeRoles } from "../roles/call-role.js";
import { runWorkflowLocked } from "../runner/lock.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
import { totalText } from "../journal/journal.js";
import { STATE_FILE } from "../runner/state.js";
import type { Deps, StepLine } from "../runner/types.js";
import { newRunId } from "../run/core/run-file/store.js";
import { outOf } from "../utils/out-of.js";
import { ending, signalOf, stepText } from "./line-output.js";

export interface StartOptions {
  verify?: string;
  /** The run a human accepted; a workflow with a gate starts only with it. */
  after?: string;
}

export interface StartIo {
  projectDir?: string;
  out?: (line: string) => void;
  /** Extra environment of the roles; tests give the fake `claude` here. */
  env?: Record<string, string>;
  /** Tests give their own signal; else SIGINT and SIGTERM abort. */
  signal?: AbortSignal;
  /** Tests give fakes of keep awake, the process list and the load source; else the real ones. */
  machine?: Pick<Deps, "keepAwake" | "processes" | "load" | "env">;
}

async function run(what: { workflow: string; text: string }, options: StartOptions, io: StartIo, out: (line: string) => void): Promise<0 | 1 | 3> {
  const projectDir = io.projectDir ?? process.cwd();
  const id = newRunId(new Date());
  const folder = join(WORKFLOW_RUNS_DIR, id);
  const roles = claudeRoles({ projectDir, runId: id, callsDir: join(projectDir, folder, "calls"), ...(io.env ? { env: io.env } : {}) });
  const own = signalOf(io.signal);
  try {
    const job = {
      projectDir,
      workflow: what.workflow,
      task: { id, text: what.text, verify: options.verify ?? "" },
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
    const answer = await runWorkflowLocked(job, { ...roles, ...io.machine, onStart, onStep });
    const end = ending(answer, join(folder, "journal.jsonl"), id);
    for (const l of end.lines) out(l);
    if (seen.length > 0) out(totalText(seen));
    return end.code;
  } finally {
    own.dispose();
  }
}

/** The refusal of a start with no task text: the workflows of the switchboard when it can be read, else why it cannot. */
function noText(projectDir: string, workflow: string, out: (line: string) => void): void {
  const { board, mistakes } = loadBoard(projectDir);
  if (board === null) {
    out(`refused: give the task text after the workflow name "${workflow}", and fix the switchboard first`);
    for (const m of mistakes) out(m);
    return;
  }
  if (!board.workflows.has(workflow)) {
    out(`refused: ${unknownWorkflow(board.files.workflows, [...board.workflows.keys()], workflow)}`);
    return;
  }
  out(`refused: give the task text after the workflow name "${workflow}"; the workflows: ${[...board.workflows.keys()].join(", ")}; ${START_EXAMPLE}`);
}

export async function startCommand(workflow: string, text: string, options: StartOptions, io: StartIo = {}): Promise<0 | 1 | 3> {
  const out = outOf(io);
  if (text.trim() === "") {
    noText(io.projectDir ?? process.cwd(), workflow, out);
    return 1;
  }
  try {
    return await run({ workflow, text }, options, io, out);
  } catch (e) {
    out(`error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
