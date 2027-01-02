/** What goes into the runner (a job and the role call) and what comes out (one answer with the record of each step). */
import type { LoadIo } from "../adapters/load/load-source.js";
import type { Wall, WallIo } from "../adapters/process/wall.js";
import type { ProcessIo } from "../adapters/process/proc-list.js";
import type { RunnerConfig } from "../switchboard/run-config.js";
import type { Files } from "../switchboard/index-file.js";
import type { Workflow, Role } from "../switchboard/types.js";
import type { StopName } from "../switchboard/words.js";
import type { Watched } from "../guards/watch.js";

export interface Task {
  id: string;
  text: string;
  /** The command that proves the task; it may be empty. */
  verify: string;
}

interface CommitText {
  /** One of the commit types of the schema of the writer; the state of a run keeps it as text. */
  type: string;
  subject: string;
}

export interface RoleRequest {
  /** The name of the role, and the role as roles.json has it. */
  name: string;
  /** The step that calls the role: the trace says where each tool call came from. */
  step: string;
  role: Role;
  task: Task;
  /** 1 for the first attempt. */
  attempt: number;
  /** Why the task came back: the text of the red step, for the first role after it; else null. */
  feedback: string | null;
  /** The commit from which a role that reads the work reads the diff: the start of the task, or the review base of the job (`fromReviewBase`). */
  base: string;
  /** The commands that this workflow leaves to the end of the story; absent for a usual run. A reader is told. */
  leftToEnd?: string[];
  /** True when `base` is the review base of the job: the diff that a reader gets is then cut at a file border when it is very long. */
  fromReviewBase?: boolean;
  /** The commands that ran since the last call of a writer, from the records of the run; a reader is told of them. */
  ran: CommandRecord[];
  /** False when no writer has run yet: `ran` is then everything since the start of the task. */
  afterWriter: boolean;
  /** The report of the last writer, from the state of the run; the reader reads it. Absent: the roles' own memory of the process. */
  report?: string;
  /** What the last review of this step found (its red text, or its notes when it was green); a reader is told. Absent when it found nothing. */
  earlierFindings?: string;
  /** The wall of the run; the call starts inside it. Absent when `run.wall` is off. */ wall?: Wall;
  /** The old test files a human allowed this task to change; empty for most tasks. */
  allowedTests?: string[];
  /** The operator, not a human, allowed those old test files. */
  operatorAllowed?: boolean;
  /** The call must end soon after the abort; the runner waits for it. */
  signal?: AbortSignal;
  /** What the run has left, in money units, and what a call of unknown cost counts as; absent for a run with no cost limit. */
  money?: { leftUnits: number; unknownUnits: number };
}

export interface Tokens { input: number; output: number; cacheRead: number; cacheWrite: number }

/** What a call of a role says about itself, for the journal. */
export interface CallInfo {
  model: string;
  effort: string | null;
  /** The sum over the calls; null when the turns of any call are unknown. */
  turns: number | null;
  /** How many calls the step made. */
  calls: number;
  /** The sum over the calls; null when the cost of any call is unknown. */
  costUsd: number | null;
  /** How many times each tool was started, over the calls of the step. */
  tools: Record<string, number>;
  /** How many times the role started the tool `Skill`. */
  skillCalls: number;
  /** The refused tool calls, summed over the calls; null when any call did not report them. */
  denials: number | null;
  /** Summed over the calls, from the record of each call; null when any call has no usage. */
  tokens: Tokens | null;
  /** Notes of the role that must not get lost, for example the findings of a review that are not blocking. */
  warnings: string[];
}

export type RoleAnswer = (
  | { kind: "ok"; commit?: CommitText }
  | { kind: "red" | "blocked" | "old-test" | "aborted" | "cost-limit"; reason: string }
) & {
  call?: CallInfo;
  /** What the role asked a human (`needsHumanDecision`) in this call. */
  questions?: string[];
  /** The report of a writer; the runner keeps it in the state of the run for the reviewer. */
  report?: string;
};

export interface Job {
  projectDir: string;
  workflow: string;
  task: Task;
  signal?: AbortSignal;
  /** The file that gets one JSON line per step and one for the answer; not written when absent. */
  journal?: string;
  /** The file of the state of the run (`state.json`), written before the first step and after each one; not written when absent. */
  stateFile?: string;
  /** Asked after each step and before the next one: why the run no longer holds the lock, or null. Set by the lock. */
  held?: () => string | null;
  /** Notes for the answer that the start knows, for example a dead run whose lock was taken over. */
  notes?: string[];
  /** `--after`: the id of an accepted run; a workflow with a gate starts only with it. */
  after?: string;
  /** Names of commands that no step of this run runs (the rule is `stepNames`). Only the program gives it, never `start`. */
  leaveOut?: string[];
  /** The commit from which a role that reads sees the work and `{files}` are filled; the guards keep the start of the run. Only the program gives it. */
  reviewBase?: string;
  /** The plan run id and the spec path of the story; only the story command gives it, for an end run. The step `hidden` needs it. */
  story?: { plan: string; spec: string };
}

export interface Deps {
  callRole: (request: RoleRequest) => Promise<RoleAnswer>;
  /** The problems of one role that the start must refuse; none when absent. */
  checkRole?: (name: string, role: Role, rolesFile: string) => string[];
  /** Called once before the first step when the guard of the switchboard is off, with the warning. */
  onStart?: (warning: string) => void;
  /** Called after each step with the line the journal gets. */
  onStep?: (line: StepLine) => void;
  /** Keeps the machine awake; `note` gets a line when the tool is missing. Returns the stop. Default: the real tool. */
  keepAwake?: (note: (line: string) => void) => () => void;
  /** The process list and the kill of the leftover processes. Default: the real one. */
  processes?: ProcessIo;
  /** The 1-minute load, the waits and the hold time. Default: the real one, read every 15 s. */
  load?: LoadIo;
  /** Where the three switches AGENT_STACK_KEEP_AWAKE, AGENT_STACK_SWEEP and AGENT_STACK_LOAD_WAIT are read. Default: the environment. */
  env?: NodeJS.ProcessEnv;
  /** The folder that holds `.agent-stack/hidden`, the hidden stores. Default: the home folder; tests give a temp folder. */
  hiddenHome?: string;
  /** The settings and test seam of the wall; the command adds the secret folders. */ wall?: WallIo;
  /** Prints a line of the wall. */ onWall?: (line: string) => void;
  /** The role call for another project folder and calls folder (the base copy of the hidden writer); absent: the step `hidden` has no writer part. */
  callRoleIn?: (projectDir: string, callsDir: string) => Deps["callRole"];
}

export interface CommandRecord {
  /** The name in the step's `run`. */
  name: string;
  cmd: string;
  /** null: the command was skipped (empty, or no file for it). */
  exit: number | null;
}

/** How one step ended. */
export interface StepResult {
  outcome: "ok" | "red" | "blocked" | "old-test" | "aborted" | "norms" | "cost-limit";
  /** Why it is not ok. */
  reason?: string;
  commands?: CommandRecord[];
  /** The sha of the commit this step made. */
  commit?: string;
  /** What the call of the role of this step says about itself. */
  call?: CallInfo;
  /** The role this step called when the step of the workflow has no role (the step `hidden`); the journal line names it. */
  role?: string;
  /** What the role of this step asked a human. */
  questions?: string[];
  /** Notes of the rules of writes that this step made first: they go to the journal line of the step. */
  warnings?: string[];
  /** The old test files that the program found changed (from the diff of git, never from a text of a role): a human may allow them. */
  oldTests?: string[];
}

/** What one rule of writes found: a line for each reason to stop, and notes that do not stop. */
export interface WriteFindings {
  stops: string[];
  warnings: string[];
}

export interface StepRecord extends StepResult {
  step: string;
  attempt: number;
}

/** The line of the journal for one step. */
export interface StepLine {
  type: "step";
  time: string;
  /** The version of agent-stack that wrote the line; a journal of an older version has no such key. */
  agentStack?: string;
  task: string;
  workflow: string;
  step: string;
  attempt: number;
  /** The role of the step, or the role named by its result (the step `hidden`); null for a step that calls no role. */
  role: string | null;
  /** The program of the role. */
  agent: string | null;
  model: string | null;
  effort: string | null;
  seconds: number;
  /** The 1-minute load before the step; null when the platform has none. */
  load: number | null;
  turns: number | null;
  /** The number of calls of the role; null for a step with no role. */
  calls: number | null;
  cost: number | null;
  /** Tool calls by tool name; null for a step with no role. */
  tools: Record<string, number> | null;
  skillCalls: number | null;
  /** The refused tool calls; null when unknown. */
  denials: number | null;
  tokens: Tokens | null;
  outcome: StepRecord["outcome"];
  reason: string | null;
  commands: CommandRecord[];
  commit: string | null;
  warnings: string[];
}

/** What an answer says about the settings of the run, apart from how it ended. */
export interface Basis {
  /** False when the run has no guarantees: the guard of the switchboard was off at the start, it went off during the run, or no check saw the code of a done run. */
  guaranteed: boolean;
  /** The sha256 of the switchboard files the run ran with; null until the copy is made, or when they could not be read. */
  switchboard: string | null;
}

export type Answer =
  /** `commit` is the last commit, null when no step of the file commits. */
  | ({ kind: "done"; commit: string | null; steps: StepRecord[]; warnings: string[] } & Basis)
  /** `oldTests`: the old test files the program found changed, for the line that tells a human how to go on. `red`: the stop is the end of the run at a red step (a story tells it from a stop for another reason). */
  | ({ kind: "stop"; name: StopName; questions: string[]; reason: string; steps: StepRecord[]; warnings: string[]; oldTests?: string[]; red?: true; spentUsd?: number; limitUsd?: number; unknownCostSteps?: number } & Basis)
  | ({ kind: "aborted"; steps: StepRecord[]; warnings: string[] } & Basis)
  /** It did not start, and nothing is changed; each reason says what to fix. */
  | { kind: "refused"; reasons: string[] };

/** The workflows of the switchboard by name; `verifying` are those with a step that runs task-verify, the only ones where a Verify of a plan runs; `writing` are those with a step whose role writes code or tests (from `writes` of the roles), the only ones where a test of a criterion can be written. */
export interface WorkflowNames {
  all: string[];
  verifying: string[];
  writing: string[];
  /** Workflow to the reasons why it cannot run a task of a story (a gate, no commit step, no task-verify); an empty list when it can. */
  faults: Record<string, string[]>;
  /** The end workflow of story.json has a step that runs evidence; absent means no. */ showing?: boolean;
}

/** The files a role wrote against the rules of writes: a human puts them back (`git checkout <before> -- <paths>`) before the run goes on. */
export interface Wrong {
  role: string;
  /** The git tree of the work tree right before the call. */
  before: string;
  paths: string[];
}

/** The state of one run of the cycle. */
export interface Run extends Basis {
  job: Job;
  /** The files of the index, for the lines that name a file. */
  boardFiles: Files;
  workflow: Workflow;
  /** The workflows of the switchboard by name: plan-check tells a task which workflow exists and runs its Verify. */
  workflows: WorkflowNames;
  roles: Map<string, Role>;
  /** The commands of gates.json by name. */
  commands: Map<string, string[]>;
  /** The other keys of gates.json that the runner uses. */
  config: Pick<RunnerConfig, "lintMatch" | "testGlobs" | "checkTimeoutMin" | "checkSilentMin" | "loadWarn" | "maxLoad" | "loadResume" | "operatorAnswers" | "wall">;
  /** The commit the task started from. */
  base: string;
  /** What only the program may change while the task runs. */
  watched: Watched;
  attempt: number;
  /** The last attempt: a red step on it is the stop `attempts-used`. A human who answers after a stop gets new attempts. */
  attemptCap: number;
  /** The old test files that a human allowed this task to change (`agent-stack resume --allow-test`). */
  allowedTests: string[];
  /** The operator, not a human, allowed some of them; left out otherwise. */
  operatorAllowed?: boolean;
  /** The report of the last writer: the reviewer reads it, also in a part of the run that began after a stop. */
  lastReport: string;
  /** Where a run that stops goes on, when that is not the step that ran last; set by the program. */
  restartAt?: number;
  /** The files that the last role call wrote against the rules of writes (not old tests), with the tree from before that call; null when none. */
  wrong: Wrong | null;
  /** What the next role call has left, from `money.ts`; undefined for a run with no cost limit. */
  money?: { leftUnits: number; unknownUnits: number };
  /** True while a step is at work: only then are the changes of a killed run the changes of that role. */
  atWork: boolean;
  /** The records before this index do not count as checks of the code: a human changed code by hand after them. */
  checksFrom: number;
  /** A stop that a resume found before any step runs: a role that was killed had broken the rules of writes. */
  earlyStop?: { name: StopName; reason: string; oldTests?: string[] };
  /** The wall of this run, open while it runs; absent when `run.wall` is off. */ wall?: Wall;
  feedback: string | null;
  /** The commit text of the last role that gave one. */
  commitText: CommitText | null;
  records: StepRecord[];
  warnings: string[];
}
