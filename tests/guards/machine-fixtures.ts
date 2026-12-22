/** Fakes for the tests of the machine guard of the runner: the process list, the load source, and a run over a temp repo. */
import type { LoadIo } from "../../src/adapters/load/load-source.js";
import { ownerValue, type ProcessIo } from "../../src/adapters/process/leftovers.js";
import type { ProcEntry } from "../../src/adapters/process/proc-types.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import type { Answer, Deps, RoleAnswer, RoleRequest, StepLine } from "../../src/runner/types.js";
import { GATES, git, ok, workflows, put, quiet, repo } from "../runner/cycle-fixtures.js";
import type { Json } from "../runner/fixtures.js";

export const ID = "r-20261216-100000";

/** The mark a process of the run ID carries in this test process. */
const MARK = ownerValue(undefined, ID, process.pid);

export const proc = (pid: number, over: Partial<ProcEntry> = {}): ProcEntry => ({
  pid,
  ppid: 1,
  pgid: pid,
  zombie: false,
  ageSec: 5,
  name: "sleep",
  owner: MARK,
  start: "1",
  ...over,
});

/** A process list that tests change: `kill` removes the pid, and the order of the events is in `events`. */
export function fakeProcesses(first: ProcEntry[] = [], markCheck: string | null = null) {
  const state = { list: [...first], killed: [] as number[], events: [] as string[], reads: 0 };
  const io: ProcessIo = {
    read() {
      state.reads++;
      return [...state.list];
    },
    readAsync() {
      return Promise.resolve(this.read());
    },
    kill(pid) {
      state.events.push(`kill ${pid}`);
      state.killed.push(pid);
      state.list = state.list.filter((e) => e.pid !== pid);
    },
    markCheck: () => markCheck,
  };
  return { io, state };
}

/** A load source that gives the readings in order (the last one repeats); `sleep` only counts. */
export function fakeLoad(readings: (number | null)[], over: Partial<LoadIo> = {}) {
  const state = { sleeps: [] as number[], reads: 0, events: [] as string[] };
  const io: LoadIo = {
    read() {
      state.events.push("read");
      return readings[Math.min(state.reads++, readings.length - 1)] ?? null;
    },
    sleep(ms) {
      state.events.push("sleep");
      state.sleeps.push(ms);
      return Promise.resolve();
    },
    minuteMs: 60_000,
    pollMs: 15_000,
    holdMs: 60_000,
    ...over,
  };
  return { io, state };
}

/** The gates of the tests of the machine guard: low load levels, and the commands `dump` and `noop`. */
const machineGates = (run: Json = {}): Json => ({
  ...GATES,
  commands: { ...(GATES["commands"] as Json), dump: "sh dump.sh", noop: "true" },
  run: { allowedCommands: ["sh good.sh", "sh mark.sh", "sh slow.sh", "true", "test", "grep", "sh dump.sh"], loadWarn: 5, maxLoad: 10, loadResume: 3, ...run },
});

const DUMP = 'mkdir -p .claude/tmp\necho "$AGENT_STACK_OWNER" > .claude/tmp/owner\n';

/** A repo on feat/x with the workflow `steps`, and the script `dump.sh` committed. */
export function machineRepo(steps: Json[], run: Json = {}): string {
  const dir = repo({ workflows: workflows(steps), gates: machineGates(run) });
  put(dir, "dump.sh", DUMP);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: scripts");
  return dir;
}

export const CHECK_ONLY: Json[] = [{ step: "check", run: ["dump"] }];

export interface Seen {
  answer: Answer;
  lines: StepLine[];
}

const job = (dir: string, signal?: AbortSignal) => ({
  projectDir: dir,
  workflow: "task",
  task: { id: ID, text: "Write the work file", verify: "" },
  ...(signal ? { signal } : {}),
});

/** Runs the cycle (no lock) with the fakes; a role answers `ok` unless `role` says else. */
export async function walkWith(dir: string, deps: Partial<Deps> = {}, role?: (call: RoleRequest) => RoleAnswer | Promise<RoleAnswer>, signal?: AbortSignal): Promise<Seen> {
  const lines: StepLine[] = [];
  const answer = await runWorkflow(job(dir, signal), {
    callRole: async (call) => (role ? role(call) : ok),
    onStep: (l) => lines.push(l),
    ...quiet(),
    ...deps,
  });
  return { answer, lines };
}

/** The same with the lock: the id of the task is a run id. */
export async function lockedWith(dir: string, deps: Partial<Deps> = {}, role?: (call: RoleRequest) => RoleAnswer | Promise<RoleAnswer>): Promise<Seen> {
  const lines: StepLine[] = [];
  const answer = await runWorkflowLocked(job(dir), {
    callRole: async (call) => (role ? role(call) : ok),
    onStep: (l) => lines.push(l),
    ...quiet(),
    ...deps,
  });
  return { answer, lines };
}

/** The locked cycle with exactly these deps: no default fake, so a missing io is the real default of the code. */
export function rawLocked(dir: string, deps: Deps): Promise<Answer> {
  return runWorkflowLocked(job(dir), deps);
}

export const warningsOf =(a: Answer): string[] => (a.kind === "refused" ? [] : a.warnings);
