/** The journal of a run: one JSON line per step and a last line with the answer, written at once, so a crash loses nothing. */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { toolVersion } from "../shared/tool-version.js";
import type { CommentBy, YesBy } from "../shared/yes-by.js";
import type { Step } from "../switchboard/types.js";
import { STOP_KINDS } from "../switchboard/words.js";
import type { Answer, CallInfo, Run, StepLine, StepRecord } from "../runner/types.js";

/** A step with no role call says nothing about a model. */
type CallFacts = { [K in keyof CallInfo]: CallInfo[K] | null };
const NO_CALL: CallFacts = { model: null, effort: null, turns: null, calls: null, costUsd: null, tools: null, skillCalls: null, denials: null, tokens: null, warnings: [] };

/** One note for each question a role asked a human; the journal line of the step and the warnings of the answer use it. */
export const QUESTION_PREFIX = "question for a human: ";
export const questionNotes = (record: { questions?: string[] }): string[] => (record.questions ?? []).map((q) => `${QUESTION_PREFIX}${q}`);

/** The questions, then the notes of the role, then those of the rules of writes. */
const notesOf = (call: CallFacts, record: StepRecord): string[] => [...questionNotes(record), ...(call.warnings ?? []), ...(record.warnings ?? [])];

export function stepLine(run: Run, step: Step, record: StepRecord, took: { seconds: number; load: number | null }): StepLine {
  const call: CallFacts = record.call ?? NO_CALL;
  const role = step.role ?? record.role ?? null;
  return {
    type: "step",
    time: new Date().toISOString(),
    agentStack: toolVersion(),
    task: run.job.task.id,
    workflow: run.job.workflow,
    step: step.step,
    attempt: record.attempt,
    role,
    agent: role === null ? null : (run.roles.get(role)?.agent ?? null),
    model: call.model,
    effort: call.effort,
    seconds: took.seconds,
    load: took.load,
    turns: call.turns,
    calls: call.calls,
    cost: call.costUsd,
    tools: call.tools,
    skillCalls: call.skillCalls,
    denials: call.denials,
    tokens: call.tokens,
    outcome: record.outcome,
    reason: record.reason ?? null,
    commands: record.commands ?? [],
    commit: record.commit ?? null,
    warnings: notesOf(call, record),
  };
}

/** The last line: how the run ended. A refusal has none: nothing ran. */
export function answerLine(job: { task: { id: string }; workflow: string; after?: string }, answer: Exclude<Answer, { kind: "refused" }>): object {
  const { steps, ...rest } = answer;
  // `after`: the accepted run this run was started with; a run with no gate has no such key.
  const after = job.after === undefined ? {} : { after: job.after };
  const stopKind = answer.kind === "stop" ? { stopKind: STOP_KINDS[answer.name] } : {};
  return { type: "answer", time: new Date().toISOString(), agentStack: toolVersion(), task: job.task.id, workflow: job.workflow, ...after, ...rest, ...stopKind, steps: steps.length };
}

/** A step with a role made a call; a step with no role has no call and costs nothing. */
export const isRoleStep = (l: { role: string | null }): boolean => l.role !== null;

/** A role step whose cost or calls is null has an unknown cost. */
export const isUnknownCost = (l: { role: string | null; cost: number | null; calls: number | null }): boolean => isRoleStep(l) && (l.cost === null || l.calls === null);

/** What a line says of the work and the cost: the journal line of a step has more, and the stats read this much. */
export type Counted = Pick<StepLine, "role" | "calls" | "cost" | "seconds">;

/** The cost of the steps in dollars; an unknown cost (a role step with no cost or no calls) is said in words, never counted as 0. */
export function costText(lines: Counted[]): string {
  const roleSteps = lines.filter(isRoleStep);
  return roleSteps.some(isUnknownCost) ? "not known for some calls" : `$${roleSteps.reduce((a, l) => a + (l.cost ?? 0), 0).toFixed(2)}`;
}

/** The seconds, the cost and the number of role calls of the whole run; an unknown cost is said in words. */
export function totalText(lines: Counted[]): string {
  // A role step that threw after its call has a role and no number of calls: its calls and cost are unknown.
  const roleSteps = lines.filter(isRoleStep);
  const calls = roleSteps.reduce((a, l) => a + (l.calls ?? 0), 0);
  const seconds = lines.reduce((a, l) => a + l.seconds, 0);
  const cost = costText(lines);
  const atLeast = roleSteps.some((l) => l.calls === null) ? "at least " : "";
  return `total: ${seconds}s, ${atLeast}${calls} role call${calls === 1 ? "" : "s"}, cost ${cost}`;
}

/** One decision of a human in a yes line: `{ allowTest: [paths] }`, `{ acceptNorm: reason }`, `{ moreUsd: n }` or `{ ruleFiles: [paths] }`. */
export type YesDecision = { allowTest: string[] } | { acceptNorm: string; norms: string[] } | { moreUsd: number } | { ruleFiles: string[] };

/** The journal line of a resume with decisions of a human: how the yes came (`popup` or `terminal`) and what it was for. */
export const yesLine = (run: string, by: YesBy, decisions: YesDecision[], time = new Date().toISOString()): object => ({ type: "yes", time, run, by, decisions });

/** The journal line of the `--comment` of a resume: who wrote it, and the text as given. */
export const commentLine = (run: string, by: CommentBy, text: string, time = new Date().toISOString()): object => ({ type: "comment", time, run, by, text });

export function appendLine(file: string, line: object): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(line)}\n`);
}
