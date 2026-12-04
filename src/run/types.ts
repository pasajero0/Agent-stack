/** Shared types of the pipeline driver (`agent-stack run`). Spec: docs/specs/v04/SPEC.md. */
// Q1: this file imports nothing, so no module can close an import cycle through it. The types that other
// modules own (spec flow, routing, run env, cleanup record, process entry) are defined here and re-exported there.

export type Mode = "task" | "quick";

/** How a human approves a spec; `spec-flow.ts` holds the list of names. */
export type SpecFlow = "merge" | "branch";

export type Tier = "S" | "M" | "L";

export type Complexity = "low" | "medium" | "high";

/** A routing that passed `checkRouting`: every value is a route string. */
export type Routing = Record<Tier, Record<Complexity, string>> & { retry: string; risky: string; scout: string };

export interface RunEnv {
  platform: string;
  release: string;
  node: string;
  agentStack: string;
  /** First line of `claude --version`, or null when it cannot be read. */
  claude: string | null;
}

/** What the spec role returns (schemas.ts re-exports it). */
export interface SpecOutput {
  specPath: string;
  summary: string;
  needsHumanDecision: string[];
  /** Full review passes the spec role made, 0..3. */
  fullPasses: number;
  findings: SpecReviewFinding[];
  excerpts: string;
}

export interface SpecReviewFinding {
  severity: "critical" | "warning" | "suggestion";
  status: "open" | "closed";
  section: string;
  line: string;
  text: string;
}

/** Which end ran a cleanup. */
export type CleanupWhen = "call" | "check" | "end" | "resume";

/** One entry of `run.cleanups`. */
export interface CleanupRecord {
  at: string;
  step: Next;
  when: CleanupWhen;
  count: number;
  failed: number;
  killed: { name: string; ageSec: number | null }[];
}

/** One process of a reading of the process list. */
export interface ProcEntry {
  pid: number;
  ppid: number;
  pgid: number;
  zombie: boolean;
  ageSec: number | null;
  name: string;
  owner: string | null;
  /** The start time; null when the list does not give it. */
  start: string | null;
}

/** The own process set of one call or one check (watch1). */
export interface OwnSet {
  /** Applies the three rules to one reading; returns the entries that joined. */
  add(list: ProcEntry[]): ProcEntry[];
  /** The set entries: pid and start time. */
  members(): { pid: number; start: string }[];
}

export type RunStatus = "running" | "waiting" | "finished" | "cancelled";

export type LimitReason = "attempts" | "blocked" | "review-loop" | "fuse" | "decision" | "test-conflict" | "tests-changed" | "refused-command";

/** Roles the driver calls Claude in. */
export type Role = "clarify" | "spec" | "plan" | "scout" | "implement" | "review";

/** The step a run is at. `implement:<task>`, `checks:<task>`, `review:<task>`, `commit:<task>` carry a task id. */
export type Next =
  | "scout"
  | "clarify"
  | "gate:answers"
  | "spec"
  | "gate:spec-merge"
  | "gate:spec-approve"
  | "plan"
  | "gate:plan-approve"
  | "base-check"
  | "gate:measure"
  | "gate:accept"
  | "gate:limit"
  | `implement:${string}`
  | `checks:${string}`
  | `review:${string}`
  | `commit:${string}`;

/** `{calls: n}`, `{usd: n}` or `"off"`. */
export type Fuse = { calls: number } | { usd: number } | "off";

export interface CheckResult {
  cmd: string;
  exit: number;
  skipped: boolean;
  /** The exit of the first run when the check was red, then green on the one rerun (defect 56). */
  firstExit?: number;
}

/** The gate:limit decisions defer1 adds; `GateRecord.decision` stays a string for the older ones. */
export type DeferDecision = "defer" | "replace-verify" | "restore";

/** A task the human deferred at gate:limit (defer1). */
export interface Deferred {
  /** 1–200 chars. */
  reason: string;
  limitReason: "attempts" | "blocked" | "review-loop";
  /** ISO time. */
  at: string;
  /** The saved work as a patch, or null. */
  patch: string | null;
}

/** One change of a task's verify command (defer1). */
export interface VerifyChange {
  from: string;
  to: string;
  at: string;
}

export interface RunTask {
  id: string;
  /** Set when the human deferred the task (defer1). A 0.6.x run file has none. */
  deferred?: Deferred;
  /** The verify changes the human made (defer1). A 0.6.x run file has none. */
  verifyChanges?: VerifyChange[];
  taskBase: string | null;
  attempts: number;
  blockingCount: number | null;
  lastFeedback: string | null;
  /** The human's answers at gate:limit for this task, oldest first; checks and review never overwrite them (Q1). A 0.6.0 run file has none. */
  humanAnswers?: string[];
  checks: CheckResult[];
  notes: string[];
  /** Changes to frozen tests or check configs the human allowed at gate:limit (AC-66). */
  allowedChanges: string[];
  /** The changes gate:limit (tests changed) listed; `a` allows exactly these (AC-66). */
  pendingChanges: string[];
  /** Q1: the changes to existing tests the implementer listed (`test — reason`); the review checks them, gate:accept shows them. */
  listedChanges?: string[];
  /** Test runner config changes that only list new test files and passed without a stop (defect 58). */
  passedChanges?: string[];
  /** sha, `"empty"` for an empty diff, or null before the commit. */
  commit: string | null;
}

/** metrics2 D1: who gave a gate answer (`--by`), and on what ground (`--ground`). */
export type AnswerBy = "chat" | "human";
export type AnswerGround = "policy" | "human";

/** The answer source a gate record gets; an absent key is not written (D1, D8). */
export interface AnswerSource {
  by?: AnswerBy;
  ground?: AnswerGround;
}

export interface GateRecord {
  gate: string;
  at: string;
  decision: string;
  comment: string | null;
  /** A plan-approve reject: the sha256 of the rejected tasks.json, so a leftover copy is known exactly (AC-14). */
  planSha256?: string;
  /** A gate:limit (decision) retry: the items the role asked, given back with the answer (AC-57). */
  asked?: string[];
  /** A gate:limit retry with a comment: the reason it answered, so a test conflict's answer stays implement's (AC-64). */
  reason?: LimitReason;
  /** A spec-approve reject: HEAD then, so the spec commit of the re-run is told from the rejected one (AC-87). */
  head?: string;
  /** A plan-approve reject: the commands the plan's tasks asked for that were refused (allow1). */
  refused?: string[];
  /** metrics2 D1: the answer source; a run file from before it, or a record made without a known source, has none. */
  by?: AnswerBy;
  ground?: AnswerGround;
}

export interface AnswerRecord {
  question: string;
  answer: string;
  /** Absent for a main answer. */
  group?: "minor";
  /** Only on a minor answer: the human changed the proposed default. */
  changed?: true;
}

/** One answer a gate prompt takes (AC-68, Contract "Gate card"). */
export interface CardAnswer {
  key: string;
  /** What comes after the key: null for the key alone. */
  follows: "text" | "number" | null;
  label: string;
}

/** One line of input a gate reads. `default` is what Enter gives, or null when Enter is no answer. */
export interface CardPrompt {
  text: string;
  default: string | null;
  answers: CardAnswer[];
}

export type CardGate = "answers" | "spec-merge" | "spec-approve" | "plan-approve" | "limit" | "measure" | "accept" | "cleanup-off";

/** One measurement before gate:accept (measure2). */
export type MeasureName = "tests" | "health" | "trace";

/** What one measurement gave; `exit` is null and `skipped` true for an empty command (m7). */
export interface MeasureResult {
  name: MeasureName;
  cmd: string;
  exit: number | null;
  skipped: boolean;
  /** The last lines of its output (`CheckRun.tail`). */
  tail: string;
}

/** The final check and the measurements of one measure source (measure2 Contract "Run file"). */
export interface Measures {
  /** The HEAD commit, plus a hash of the uncommitted changes outside `.claude/tmp` (the accept source). */
  source: string;
  /** The final check, null when the mode has none. */
  final: { cmd: string; exit: number; tail: string } | null;
  results: MeasureResult[];
}

/** What a gate shows, built once and kept in the run file (AC-68, AC-69). */
export interface GateCard {
  gate: CardGate;
  run: string;
  stage: string | null;
  title: string;
  /** Never cut here; the terminal print cuts long one-line facts, except those in `keep`. */
  facts: string[];
  /** Indexes of facts the terminal never cuts: a verify, an AC-66 change line, an AC-32 line. */
  keep: number[];
  prompts: CardPrompt[];
  /** The inputs the gate decides on: the sha256 of tasks.json (plan-approve), the HEAD commit (accept); else null. */
  source: string | null;
  /** The command to continue. */
  hint: string;
}

/** One step as it ran (AC-81); `end` is null while it runs or a gate waits. */
export interface StepTime {
  step: Next | "measure"; // F1: `measure` is gate:measure running its measurements (work); never a `next`
  start: string;
  end: string | null;
}

/** One call stopped for a silence (Q1): the role, the task if any, the ISO time and the seconds of silence. */
export interface QuietStop {
  role: Role;
  task?: string;
  at: string;
  seconds: number;
}

export interface RunFile {
  id: string;
  description: string;
  mode: Mode;
  /** Copied from gates.json at start; a run file without it reads as `merge` (AC-83, AC-84). */
  specFlow: SpecFlow;
  /** The git blob id of the spec the human approved at gate:spec-approve, or null (AC-87). */
  specApproved: string | null;
  status: RunStatus;
  next: Next;
  returnTo: Next | null;
  limitReason: LimitReason | null;
  /** Clarify output (questions, size, stage, split); null until clarify returns. */
  proposal: unknown;
  /** The confirmed stage id; null until gate:answers confirms one (and for an epic or a quick run). */
  stage: string | null;
  /** `--stage`: the stage id gate:answers proposes, or null. */
  stagePrefill: string | null;
  size: "task" | "story" | "epic" | null;
  branch: string;
  baseCommit: string | null;
  tasks: RunTask[];
  createdBranches: string[];
  gates: GateRecord[];
  answers: AnswerRecord[];
  humanDecisions: string[];
  costUsd: number;
  /** Calls whose cost is unknown (killed, or no total_cost_usd); not counted in costUsd (AC-62). */
  costUnknownCalls: number;
  calls: number;
  fuse: Fuse;
  /** The card of the gate the run waits at; null when it waits at none (AC-68). */
  card: GateCard | null;
  /** The time of every step (AC-81). */
  steps: StepTime[];
  /** The estimated work time in seconds, or null (AC-81). */
  estimateSec: number | null;
  /**
   * `run quick --cell`: the routing cell Q1 uses instead of M·medium, or null (effort1 AC-28). Optional: a run file
   * without the key (0.4.7) reads as null and stays without it.
   */
  cell?: string | null;
  /** The command a gate:limit `refused-command` stop names (allow1); removed on retry or cancel. */
  refused?: { what: string; cmd: string; why: string };
  /** Q1: set by `v` at gate:limit (the stop's reason); the next checks run that is red stops there again, no attempt counted. */
  handFix?: LimitReason;
  /** The cleanups that killed leftover processes (stop1). Optional: an older run file has none. */
  cleanups?: CleanupRecord[];
  /** Why cleanup is off for this run (stop1); absent when it is on. */
  cleanupOff?: string;
  /** Q1: every call the driver stopped for a silence and started again. Optional: an older run file has none. */
  quietStops?: QuietStop[];
  /** Set when the user stopped the run (stop1). */
  interruptedBy?: "stop";
  /** The machine and tool versions at the start (checks1 AC-3). Optional: an older run file has none. */
  env?: RunEnv;
  /** The last measurements before gate:accept (measure2). Optional: an older run file has none. */
  measures?: Measures;
  /** Q1: the tree hash of HEAD when gate:measure found every measurement green on a clean tree. Optional. */
  greenTree?: string;
  /** Q1: the test command that ran green on `greenTree`; base-check skips only when the command is still the same. */
  greenTestCmd?: string;
  /** Q1: the commands this run saw exit 0 on a clean tree, so gate:measure does not run them again there. Optional. */
  greenRuns?: GreenRun[];
}

/** Q1: one command that exited 0 (on its first run) on the clean tree `tree`. */
export interface GreenRun {
  tree: string;
  cmd: string;
}

/** gates.json values the driver needs, with the `run` key's defaults filled in. */
export interface RunConfig {
  maxTurns: number;
  fuse: Fuse;
  stepTimeoutMin: number;
  checkTimeoutMin: number;
  /** Q1: minutes a call may print nothing, with no Bash tool open, before the driver stops it and starts it again. */
  quietTimeoutMin: number;
  quickReviewLines: number;
  /** `testFile`: a prefix that runs the test files given after it (e.g. `pnpm vitest run`); the implement role may use it. */
  commands: { test: string; lint: string; testFile?: string };
  lintMatch: string[];
  /** Test files (`gates.json → testGlobs`): their tests are frozen at a task's base (AC-66). */
  testGlobs: string[];
  specsDir: string;
  adrDir: string;
  baseBranch: string;
  /** `gates.json → specFlow` (AC-83). */
  specFlow: SpecFlow;
  stagePattern: string;
  /** The glossary file: the spec role may edit it, and `trace --terms` checks against it; "" for none (AC-8, AC-59). */
  glossary: string;
  /** `gates.json → routing`, checked when the run starts or resumes (effort1 AC-1). */
  routing: Routing;
}
