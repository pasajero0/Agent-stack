/**
 * The step order as an explicit table: (step, event) → new `next`. Spec: docs/specs/v04/SPEC.md,
 * "Model and state transitions". The engine never takes the next step from the model's output (AC-1).
 */
import type { Next, RunStatus } from "../types/types.js";

/** `next` without its task id. */
export type StepKind =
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
  | "implement"
  | "checks"
  | "review"
  | "related"
  | "commit";

/** The steps of the task cycle; their `next` carries a task id. */
type TaskStep = "implement" | "checks" | "review" | "related" | "commit";

/** `next` values that carry no task id. */
type FixedStep = Exclude<StepKind, TaskStep>;

/** What a step handler reports. Task-mode events (T9) are added here with their rows below. */
type EventType =
  | "green" // base-check: test exits 0; `task` is the first task
  | "brief" // base-check of a task run: test exits 0, the plan step writes the task brief (taskplan1 AC-5)
  | "briefed" // plan of a task run: the brief is valid and committed; `task` is task-1 (taskplan1 AC-6)
  | "done" // implement: DONE
  | "retry" // a failed attempt with attempts left
  | "limit" // attempts used, BLOCKED, TEST_CONFLICT, review loop or a decision; the handler set limitReason and returnTo
  | "fuse" // the fuse is reached before a call; the handler set returnTo
  | "review" // checks green, review needed
  | "related" // no review left to do, and commands.related has files to run
  | "commit" // no review left to do and no related check to run, or the related check is green
  | "pass" // review does not block, and no related check to run
  | "committed" // commit made (or empty diff); `task` is the next task
  | "committed-last" // commit made (or empty diff) and no task follows
  | "measured" // gate:measure: every measurement green or skipped (measure2 AC-2)
  | "remeasure" // gate:accept: the measure source changed or measures are missing (measure2 AC-9)
  | "accept"
  | "reject" // gate:accept reject; `task` is the new fix task
  | "cancel"
  | "resume" // gate:limit retry or raise
  | "deferred" // gate:limit `d <reason>`: the task is deferred; `task` is the next task (defer1 AC-1)
  | "deferred-last" // gate:limit `d <reason>`: the task is deferred and no task follows (defer1 AC-1)
  | "no-input" // a gate without input: not in the table; the loop sets waiting and exits 3 (AC-29)
  // ---- story mode only ----
  | "scouted" // scout: the scout map is written, or was already there (scout1 AC-4, AC-19)
  | "clarified" // clarify: valid output stored as proposal
  | "answered" // gate:answers: size task/story and a valid stage id confirmed
  | "epic" // gate:answers: size epic confirmed, split.md written
  | "spec-done" // spec: SPEC.md in bounds and committed on spec/<stage>
  | "spec-committed" // spec, flow branch: SPEC.md committed on the run's branch (AC-85, AC-87)
  | "reapproved" // gate:spec-approve after a spec change: approved again (AC-88)
  | "spec-changed" // the spec changed since its approval; the handler set returnTo (AC-88)
  | "replan" // gate:spec-approve after a change: `p` approved the spec and set the replan marker (replan1 AC-2)
  | "merged" // gate:spec-merge: the spec is on the base ref, <stage>-<slug> created
  | "planned" // plan: a valid plan in bounds
  | "approve" // gate:plan-approve: approved (its reject reuses "reject")
  | "plan-committed" // gate:plan-approve in plan mode: the spec and the plan are committed, the run ends (ADR 0016)
  | "replanned"; // gate:plan-approve: a replanned plan approved, the marker from implement or gate:accept; `task` is the first new sub-task (replan1 AC-6)

export interface StepEvent {
  type: EventType;
  /** The task an event moves to, where the target needs one. */
  task?: string;
  /** The gate decided nothing on a changed source: the answers stay for the next gate, which refuses them (measure2 AC-9). */
  unseen?: boolean;
}

type Target =
  | FixedStep
  | "implement:<event>"
  | "implement:<same>"
  | "checks:<same>"
  | "review:<same>"
  | "related:<same>"
  | "commit:<same>"
  | "<returnTo>"
  | "finished"
  | "cancelled";

interface Row {
  from: readonly StepKind[];
  event: EventType;
  to: Target;
  ac: string;
}

const TASK_STEPS: readonly StepKind[] = ["implement", "checks", "review", "related", "commit"];
const GATES: readonly StepKind[] = ["gate:answers", "gate:spec-merge", "gate:spec-approve", "gate:plan-approve", "gate:measure", "gate:accept", "gate:limit"];
/** Steps that make a Claude call, so the fuse can stop them. */
const CALL_STEPS: readonly StepKind[] = ["scout", "clarify", "spec", "plan", "implement", "review"];

const TABLE: readonly Row[] = [
  // ---- task mode, and the story-mode rows shared with it ----
  { from: ["base-check"], event: "green", to: "implement:<event>", ac: "AC-15, AC-24" },
  // ---- task mode only: the task brief before implement (taskplan1) ----
  { from: ["base-check"], event: "brief", to: "plan", ac: "taskplan1 AC-5" },
  { from: ["plan"], event: "briefed", to: "implement:<event>", ac: "taskplan1 AC-6" },
  { from: ["implement"], event: "done", to: "checks:<same>", ac: "AC-16, AC-19" },
  { from: ["checks"], event: "review", to: "review:<same>", ac: "AC-20, AC-25" },
  { from: ["checks", "related"], event: "commit", to: "commit:<same>", ac: "AC-25" },
  { from: ["review"], event: "pass", to: "commit:<same>", ac: "AC-20" },
  // Q1: commands.related runs after the review, right before the commit.
  { from: ["checks", "review"], event: "related", to: "related:<same>", ac: "AC-25" },
  { from: ["commit"], event: "committed", to: "implement:<event>", ac: "AC-20, AC-46" },
  // measure2 AC-1 (A7): the last commit goes through gate:measure, which runs the final check and the measurements.
  { from: ["commit"], event: "committed-last", to: "gate:measure", ac: "AC-21, AC-25, measure2 AC-1" },
  { from: ["gate:measure"], event: "measured", to: "gate:accept", ac: "measure2 AC-2" },
  { from: ["gate:accept"], event: "remeasure", to: "gate:measure", ac: "measure2 AC-9" },
  { from: ["gate:accept"], event: "accept", to: "finished", ac: "AC-22" },
  { from: ["gate:accept", "gate:measure"], event: "reject", to: "implement:<event>", ac: "AC-22, measure2 AC-4" },
  // ---- story mode only: scout, clarify, gate:answers, spec, gate:spec-merge, plan, gate:plan-approve ----
  { from: ["scout"], event: "scouted", to: "clarify", ac: "scout1 AC-4, AC-19" },
  { from: ["clarify"], event: "clarified", to: "gate:answers", ac: "AC-6" },
  { from: ["gate:answers"], event: "answered", to: "spec", ac: "AC-7, AC-8" },
  { from: ["gate:answers"], event: "epic", to: "finished", ac: "AC-9" },
  { from: ["spec"], event: "spec-done", to: "gate:spec-merge", ac: "AC-10" },
  { from: ["gate:spec-merge"], event: "merged", to: "plan", ac: "AC-11" },
  // ---- story mode, spec flow branch (AC-85 to AC-88) ----
  { from: ["spec"], event: "spec-committed", to: "gate:spec-approve", ac: "AC-87" },
  { from: ["gate:spec-approve"], event: "approve", to: "plan", ac: "AC-87" },
  { from: ["gate:spec-approve"], event: "reject", to: "spec", ac: "AC-87" },
  { from: ["gate:spec-approve"], event: "reapproved", to: "<returnTo>", ac: "AC-88" },
  { from: ["gate:spec-approve"], event: "replan", to: "plan", ac: "replan1 AC-2" },
  { from: ["implement", "gate:plan-approve", "gate:accept"], event: "spec-changed", to: "gate:spec-approve", ac: "AC-88" },
  { from: ["plan"], event: "planned", to: "gate:plan-approve", ac: "AC-12, AC-13" },
  { from: ["gate:plan-approve"], event: "approve", to: "base-check", ac: "AC-14, replan1 AC-14" },
  { from: ["gate:plan-approve"], event: "plan-committed", to: "finished", ac: "ADR-0016 P1" },
  { from: ["gate:plan-approve"], event: "replanned", to: "implement:<event>", ac: "replan1 AC-6" },
  { from: ["gate:plan-approve"], event: "reject", to: "plan", ac: "AC-14" },
  // ---- from any step ----
  { from: GATES, event: "cancel", to: "cancelled", ac: "AC-28" },
  { from: TASK_STEPS, event: "retry", to: "implement:<same>", ac: "AC-33, AC-34, AC-38, AC-42, AC-43" },
  { from: TASK_STEPS, event: "limit", to: "gate:limit", ac: "AC-33, AC-34, AC-38, AC-39" },
  { from: CALL_STEPS, event: "fuse", to: "gate:limit", ac: "AC-35" },
  { from: ["spec", "plan"], event: "limit", to: "gate:limit", ac: "AC-57" },
  // allow1 AC-10: a refused check command at base-check, at gate:measure's final check or measurement, or at
  // gate:accept's final check (a run file without kept measurements).
  { from: ["base-check", "gate:measure", "gate:accept"], event: "limit", to: "gate:limit", ac: "allow1 AC-10, measure2 AC-10" },
  { from: ["gate:limit"], event: "resume", to: "<returnTo>", ac: "AC-31" },
  { from: ["gate:limit"], event: "deferred", to: "implement:<event>", ac: "defer1 AC-1, AC-13" },
  { from: ["gate:limit"], event: "deferred-last", to: "gate:measure", ac: "defer1 AC-1, AC-13, measure2 AC-1" },
];

const FIXED: readonly FixedStep[] = [
  "scout",
  "clarify",
  "gate:answers",
  "spec",
  "gate:spec-merge",
  "gate:spec-approve",
  "plan",
  "gate:plan-approve",
  "base-check",
  "gate:measure",
  "gate:accept",
  "gate:limit",
];

const TASK_NEXT = /^(implement|checks|review|related|commit):(.+)$/;

/** Splits `next` into its step kind and task id. */
export function parseNext(next: Next): { kind: StepKind; task: string | null } {
  const m = TASK_NEXT.exec(next);
  if (m) {
    const kind = TASK_STEPS.find((k) => k === m[1]);
    if (kind !== undefined) return { kind, task: m[2] ?? "" };
  }
  const fixed = FIXED.find((k) => k === next);
  if (fixed === undefined) throw new Error(`unknown step ${next}`);
  return { kind: fixed, task: null };
}


export function taskNext(kind: TaskStep, task: string): Next {
  switch (kind) {
    case "implement":
      return `implement:${task}`;
    case "checks":
      return `checks:${task}`;
    case "review":
      return `review:${task}`;
    case "related":
      return `related:${task}`;
    case "commit":
      return `commit:${task}`;
  }
}

interface Transition {
  next: Next;
  status: RunStatus;
}

/**
 * The new `next` (and status) for `event` at `from`. `returnTo` is the run's, read by gate:limit's resume.
 * A pair the table does not list is a bug in the engine, so it throws.
 */
export function transition(from: Next, event: StepEvent, returnTo: Next | null): Transition {
  const { kind, task } = parseNext(from);
  const row = TABLE.find((r) => r.event === event.type && r.from.includes(kind));
  if (!row) throw new Error(`no transition from ${from} on event "${event.type}"`);
  const need = (v: string | null | undefined, what: string): string => {
    if (v === null || v === undefined || v === "") throw new Error(`transition from ${from} on "${event.type}" needs ${what}`);
    return v;
  };
  switch (row.to) {
    case "finished":
    case "cancelled":
      return { next: from, status: row.to };
    case "<returnTo>":
      if (returnTo === null) throw new Error(`transition from ${from} on "${event.type}" needs returnTo`);
      return { next: returnTo, status: "running" };
    case "implement:<event>":
      return { next: taskNext("implement", need(event.task, "a task")), status: "running" };
    case "implement:<same>":
      return { next: taskNext("implement", need(task, "a task")), status: "running" };
    case "checks:<same>":
      return { next: taskNext("checks", need(task, "a task")), status: "running" };
    case "review:<same>":
      return { next: taskNext("review", need(task, "a task")), status: "running" };
    case "related:<same>":
      return { next: taskNext("related", need(task, "a task")), status: "running" };
    case "commit:<same>":
      return { next: taskNext("commit", need(task, "a task")), status: "running" };
    default:
      return { next: row.to, status: "running" };
  }
}
