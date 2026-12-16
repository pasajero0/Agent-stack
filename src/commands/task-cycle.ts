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
import type { Answer, Deps, StepLine } from "../line/task-cycle/types.js";
import { abortOnSignals } from "../run/adapters/process/signals.js";
import { newRunId } from "../run/core/run-file/store.js";
import { outOf } from "../utils/out-of.js";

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

/** A command name says "(not run)" when no command of that name has an exit code. */
function commandsText(commands: StepLine["commands"]): string {
  const ran = new Set(commands.filter((c) => c.exit !== null).map((c) => c.name));
  return [...new Set(commands.map((c) => c.name))].map((n) => (ran.has(n) ? n : `${n} (not run)`)).join(", ");
}

function stepText(l: StepLine): string {
  const what = l.role ?? (l.commands.length > 0 ? commandsText(l.commands) : l.step);
  return `step ${l.step}#${l.attempt} ${what} ${l.outcome} ${l.seconds}s`;
}

/** The lines of the answer and the exit code. A run that had no guard of the switchboard says so on its own line first. */
function ending(answer: Answer, journal: string): { lines: string[]; code: 0 | 1 | 3 } {
  const end = endOf(answer, journal);
  return answer.kind !== "refused" && !answer.guaranteed ? { ...end, lines: ["NO GUARANTEES", ...end.lines] } : end;
}

function endOf(answer: Answer, journal: string): { lines: string[]; code: 0 | 1 | 3 } {
  const where = `journal: ${journal}`;
  switch (answer.kind) {
    case "done":
      return { lines: [answer.commit === null ? "done: no commit" : `done: commit ${answer.commit.slice(0, 7)}`, ...answer.warnings.map((w) => `warning: ${w}`), where], code: 0 };
    case "stop":
      return { lines: [`stop: ${answer.name}`, ...answer.questions.map((q) => `question: ${q}`), `reason: ${answer.reason}`, ...answer.warnings.map((w) => `warning: ${w}`), where], code: 3 };
    case "aborted":
      return { lines: ["aborted", ...answer.warnings.map((w) => `warning: ${w}`), where], code: 1 };
    case "refused":
      return { lines: ["refused: the task did not start, and nothing is changed", ...answer.reasons.map((r) => `- ${r}`)], code: 1 };
  }
}

const signalOf = (io: TaskCycleIo): { signal: AbortSignal; dispose: () => void } =>
  io.signal === undefined ? abortOnSignals() : { signal: io.signal, dispose: () => undefined };

async function run(text: string, options: TaskCycleOptions, io: TaskCycleIo, out: (line: string) => void): Promise<0 | 1 | 3> {
  const projectDir = io.projectDir ?? process.cwd();
  const id = newRunId(new Date());
  const folder = join(LINE_RUNS_DIR, id);
  const roles = claudeRoles({ projectDir, runId: id, callsDir: join(projectDir, folder, "calls"), ...(io.env ? { env: io.env } : {}) });
  const own = signalOf(io);
  try {
    const job = {
      projectDir,
      pipeline: options.pipeline ?? DEFAULT_PIPELINE,
      task: { id, text, verify: options.verify ?? "" },
      journal: join(projectDir, folder, "journal.jsonl"),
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
    const end = ending(answer, join(folder, "journal.jsonl"));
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
