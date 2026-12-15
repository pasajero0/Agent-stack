/** What goes into task-cycle (a job and the role call) and what comes out (one answer with the record of each step). */
import type { CommitType } from "../../run/core/rules/role-schemas.js";
import type { RunConfig } from "../../run/core/types/types-modules.js";
import type { Pipeline, Role } from "../switchboard/types.js";
import type { StopName } from "../switchboard/words.js";
import type { Watched } from "./guards.js";

export interface Task {
  id: string;
  text: string;
  /** The command that proves the task; it may be empty. */
  verify: string;
}

interface CommitText {
  type: CommitType;
  subject: string;
}

export interface RoleRequest {
  /** The name of the role, and the role as roles.json has it. */
  name: string;
  role: Role;
  task: Task;
  /** 1 for the first attempt. */
  attempt: number;
  /** Why the task came back: the text of the red step, for the first role after it; else null. */
  feedback: string | null;
  /** The call must end soon after the abort; task-cycle waits for it. */
  signal?: AbortSignal;
}

export type RoleAnswer = { kind: "ok"; commit?: CommitText } | { kind: "red" | "blocked" | "old-test"; reason: string };

export interface Job {
  projectDir: string;
  pipeline: string;
  task: Task;
  signal?: AbortSignal;
}

export interface Deps {
  callRole: (request: RoleRequest) => Promise<RoleAnswer>;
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
  outcome: "ok" | "red" | "blocked" | "old-test" | "aborted";
  /** Why it is not ok. */
  reason?: string;
  commands?: CommandRecord[];
  /** The sha of the commit this step made. */
  commit?: string;
}

interface StepRecord extends StepResult {
  step: string;
  attempt: number;
}

export type Answer =
  /** `commit` is the last commit, null when no step of the file commits. */
  | { kind: "done"; commit: string | null; steps: StepRecord[]; warnings: string[] }
  | { kind: "stop"; name: StopName; question: string; reason: string; steps: StepRecord[] }
  | { kind: "aborted"; steps: StepRecord[] }
  /** It did not start, and nothing is changed; each reason says what to fix. */
  | { kind: "refused"; reasons: string[] };

/** The state of one run of the cycle. */
export interface Run {
  job: Job;
  pipeline: Pipeline;
  roles: Map<string, Role>;
  /** The commands of gates.json by name. */
  commands: Map<string, string[]>;
  /** The other keys of gates.json that task-cycle uses. */
  config: Pick<RunConfig, "lintMatch" | "testGlobs" | "checkTimeoutMin" | "checkSilentMin">;
  /** The commit the task started from. */
  base: string;
  /** What only the program may change while the task runs. */
  watched: Watched;
  attempt: number;
  feedback: string | null;
  /** The commit text of the last role that gave one. */
  commitText: CommitText | null;
  records: StepRecord[];
  warnings: string[];
}
