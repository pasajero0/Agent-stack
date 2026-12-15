/** The journal of a run: one JSON line per step and a last line with the answer, written at once, so a crash loses nothing. */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Step } from "../switchboard/types.js";
import type { Answer, CallInfo, CommandRecord, Run, StepRecord } from "./types.js";

export interface StepLine {
  type: "step";
  time: string;
  task: string;
  pipeline: string;
  step: string;
  attempt: number;
  /** The role, or null for a step that runs commands or commits. */
  role: string | null;
  /** The program of the role. */
  agent: string | null;
  model: string | null;
  effort: string | null;
  seconds: number;
  turns: number | null;
  /** The number of calls of the role; null for a step with no role. */
  calls: number | null;
  cost: number | null;
  outcome: StepRecord["outcome"];
  reason: string | null;
  commands: CommandRecord[];
  commit: string | null;
  warnings: string[];
}

/** A step with no role call says nothing about a model. */
type CallFacts = { [K in keyof CallInfo]: CallInfo[K] | null };
const NO_CALL: CallFacts = { model: null, effort: null, turns: null, calls: null, costUsd: null, warnings: [] };

/** The notes of the role, then those of the rules of writes. */
const notesOf = (call: CallFacts, record: StepRecord): string[] => [...(call.warnings ?? []), ...(record.warnings ?? [])];

export function stepLine(run: Run, step: Step, record: StepRecord, seconds: number): StepLine {
  const call: CallFacts = record.call ?? NO_CALL;
  const role = step.role ?? null;
  return {
    type: "step",
    time: new Date().toISOString(),
    task: run.job.task.id,
    pipeline: run.job.pipeline,
    step: step.step,
    attempt: record.attempt,
    role,
    agent: role === null ? null : (run.roles.get(role)?.agent ?? null),
    model: call.model,
    effort: call.effort,
    seconds,
    turns: call.turns,
    calls: call.calls,
    cost: call.costUsd,
    outcome: record.outcome,
    reason: record.reason ?? null,
    commands: record.commands ?? [],
    commit: record.commit ?? null,
    warnings: notesOf(call, record),
  };
}

/** The last line: how the run ended. A refusal has none: nothing ran. */
export function answerLine(job: { task: { id: string }; pipeline: string }, answer: Exclude<Answer, { kind: "refused" }>): object {
  const { steps, ...rest } = answer;
  return { type: "answer", time: new Date().toISOString(), task: job.task.id, pipeline: job.pipeline, ...rest, steps: steps.length };
}

export function appendLine(file: string, line: object): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(line)}\n`);
}
