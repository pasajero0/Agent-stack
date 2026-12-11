/**
 * Run file validation: builds a fresh `RunFile` from parsed JSON, or names the first bad field. `store.ts`
 * reads and writes the file; this module only checks it. The field checks are in `run-file-fields.ts`, the
 * record checks in `run-file-records.ts`.
 */
import { parseFuse } from "../config/config.js";
import { isRecord } from "../../../utils/is-record.js";
import { changeFields } from "./run-file-changes.js";
import { measureFields } from "./run-file-measure.js";
import {
  answer,
  card,
  check,
  cleanup,
  cellOf,
  deferred,
  envOf,
  gate,
  measuresOf,
  quietStop,
  refusedOf,
  replanOf,
  stepTime,
  verifyChange,
} from "./run-file-records.js";
import { loadStopOf } from "./run-file-load.js";
import { arr, bad, count, gitId, LIMITS, next, obj, oneOf, str, strings, strOrNull } from "./run-file-fields.js";
import { SIZES } from "../config/lists.js";
import { DEFAULT_SPEC_FLOW, SPEC_FLOWS } from "../config/spec-flow.js";
import type { Mode, RunFile, RunStatus, CycleRecord } from "../types/types.js";

const STATUSES: readonly RunStatus[] = ["running", "waiting", "finished", "cancelled"];
const MODES: readonly Mode[] = ["task", "story", "plan"];
/** The word set a run file the driver writes names. A run file without `names` holds the old words (ADR 0015). */
export const RUN_NAMES = "jira";
/** Old mode word → new mode word: quick → task, task → story. */
const OLD_MODES: Readonly<Record<string, Mode>> = { quick: "task", task: "story" };
const REVIEW_DEPTHS = ["small", "full"] as const;

function task(v: unknown, f: string): CycleRecord {
  const o = obj(v, f);
  return {
    id: str(o.id, `${f}.id`),
    taskBase: strOrNull(o.taskBase, `${f}.taskBase`),
    // A run file written before the moved-branch stop has none of these.
    ...(o.leftHead === undefined ? {} : { leftHead: gitId(o.leftHead, `${f}.leftHead`) }),
    ...(o.movedHead === undefined ? {} : { movedHead: gitId(o.movedHead, `${f}.movedHead`) }),
    ...(o.handCommit === undefined ? {} : { handCommit: gitId(o.handCommit, `${f}.handCommit`) }),
    attempts: count(o.attempts, `${f}.attempts`),
    blockingCount: o.blockingCount === null ? null : count(o.blockingCount, `${f}.blockingCount`),
    lastFeedback: strOrNull(o.lastFeedback, `${f}.lastFeedback`),
    // Q1: a run file written by 0.6.0 has none.
    ...(o.humanAnswers === undefined ? {} : { humanAnswers: strings(o.humanAnswers, `${f}.humanAnswers`) }),
    ...(o.keptRoute === undefined ? {} : { keptRoute: count(o.keptRoute, `${f}.keptRoute`) }),
    // defer1 AC-12: a 0.6.x run file has neither.
    ...(o.deferred === undefined ? {} : { deferred: deferred(o.deferred, `${f}.deferred`) }),
    ...(o.verifyChanges === undefined ? {} : { verifyChanges: arr(o.verifyChanges, `${f}.verifyChanges`, verifyChange) }),
    // cycle1 AC-5: a run file written before the review recorded its depth has none.
    ...(o.reviewDepth === undefined ? {} : { reviewDepth: oneOf(REVIEW_DEPTHS, o.reviewDepth, `${f}.reviewDepth`) }),
    checks: arr(o.checks, `${f}.checks`, (x) => check(x, `${f}.checks`)),
    notes: strings(o.notes, `${f}.notes`),
    ...changeFields(o, f, strings),
    commit: strOrNull(o.commit, `${f}.commit`),
  };
}

/** Field-by-field check of a parsed run file; throws `Malformed(<field>)`. */
export function toRunFile(v: unknown, id: string): RunFile {
  const o = obj(v, "run.json");
  if (o.id !== id) bad("id");
  const costUsd = typeof o.costUsd === "number" && Number.isFinite(o.costUsd) && o.costUsd >= 0 ? o.costUsd : bad("costUsd");
  // A run file without `names: "jira"` holds the old mode words.
  const mode = oneOf(MODES, o.names === RUN_NAMES ? o.mode : typeof o.mode === "string" ? OLD_MODES[o.mode] : o.mode, "mode");
  return {
    id,
    description: str(o.description, "description"),
    mode,
    // AC-84: a run file from before the spec flow reads as merge.
    specFlow: o.specFlow === undefined ? DEFAULT_SPEC_FLOW : oneOf(SPEC_FLOWS, o.specFlow, "specFlow"),
    specApproved: o.specApproved === undefined || o.specApproved === null ? null : gitId(o.specApproved, "specApproved"),
    status: oneOf(STATUSES, o.status, "status"),
    next: next(o.next, "next"),
    returnTo: o.returnTo === null ? null : next(o.returnTo, "returnTo"),
    limitReason: o.limitReason === null ? null : oneOf(LIMITS, o.limitReason, "limitReason"),
    proposal: o.proposal === null || isRecord(o.proposal) ? o.proposal : bad("proposal"),
    stage: strOrNull(o.stage, "stage"),
    stagePrefill: strOrNull(o.stagePrefill, "stagePrefill"),
    size: o.size === null ? null : oneOf(SIZES, o.size, "size"),
    branch: str(o.branch, "branch"),
    baseCommit: strOrNull(o.baseCommit, "baseCommit"),
    tasks: arr(o.tasks, "tasks", task),
    createdBranches: strings(o.createdBranches, "createdBranches"),
    gates: arr(o.gates, "gates", (x) => gate(x, "gates")),
    answers: arr(o.answers, "answers", (x) => answer(x, "answers")),
    humanDecisions: strings(o.humanDecisions, "humanDecisions"),
    costUsd,
    // AC-62: a run file from before this field reads as 0.
    costUnknownCalls: o.costUnknownCalls === undefined ? 0 : count(o.costUnknownCalls, "costUnknownCalls"),
    calls: count(o.calls, "calls"),
    fuse: parseFuse(o.fuse) ?? bad("fuse"),
    card: card(o.card, "card"),
    // AC-81: a run file from before these fields has no times.
    steps: o.steps === undefined ? [] : arr(o.steps, "steps", stepTime),
    estimateSec: o.estimateSec === undefined || o.estimateSec === null ? null : count(o.estimateSec, "estimateSec"),
    // effort1 AC-31: a run file from before this field has none; only a task run may name a cell.
    ...(o.cell === undefined ? {} : { cell: cellOf(o.cell, mode) }),
    // ADR 0016: only a run from a plan has it.
    ...(o.fromPlan === undefined ? {} : { fromPlan: o.fromPlan === true ? (true as const) : bad("fromPlan") }),
    // allow1 AC-11: a run file from before this stage has none.
    ...(o.refused === undefined ? {} : { refused: refusedOf(o.refused) }),
    // Q1 load guard: a run file from before it has none.
    ...(o.loadStop === undefined ? {} : { loadStop: loadStopOf(o.loadStop) }),
    // Q1: a run file from before this stage has none.
    ...(o.handFix === undefined ? {} : { handFix: oneOf(LIMITS, o.handFix, "handFix") }),
    // Q1: a run file from before the quiet stops has none.
    ...(o.quietStops === undefined ? {} : { quietStops: arr(o.quietStops, "quietStops", quietStop) }),
    // stop1 AC-13: a run file from before this stage has none of these.
    ...(o.cleanups === undefined ? {} : { cleanups: arr(o.cleanups, "cleanups", cleanup) }),
    ...(o.cleanupOff === undefined ? {} : { cleanupOff: o.cleanupOff !== "" ? str(o.cleanupOff, "cleanupOff") : bad("cleanupOff") }),
    ...(o.interruptedBy === undefined ? {} : { interruptedBy: o.interruptedBy === "stop" ? ("stop" as const) : bad("interruptedBy") }),
    // checks1 AC-4: a run file from before this stage has none.
    ...(o.env === undefined ? {} : { env: envOf(o.env) }),
    // replan1 AC-12: a 0.6.x run file has none.
    ...(o.replan === undefined ? {} : { replan: replanOf(o.replan) }),
    // taskplan1 AC-6: a story run and a run file from before the task brief have none.
    ...(o.briefCommit === undefined ? {} : { briefCommit: gitId(o.briefCommit, "briefCommit") }),
    ...measureFields(o, { bad, gitId, measures: measuresOf }),
  };
}
