/** The reviewer part of the measure: each defect is planted on its base commit and the reviewer reads the diff twice. */
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { claudeRoles } from "../roles/call-role.js";
import { parseReview } from "../roles/answer-parse.js";
import type { Deps, RoleAnswer } from "../runner/types.js";
import { RunError } from "../shared/errors.js";
import { loadBoard } from "../switchboard/load.js";
import { plantedSettings } from "../switchboard/run-config.js";
import type { Role, Step } from "../switchboard/types.js";
import { isRecord } from "../utils/is-record.js";
import { checkoutDetached, restore, type Copy } from "./copy.js";
import type { PlantedEntry } from "./list.js";
import { callOutcome, plantedLines } from "./match.js";
import { fileText, plant } from "./plant.js";
import type { BaseInput, CallRecord, DefectRecord } from "./types.js";

/** The workflow whose reviewer step names the role and the step of the calls (answer A5). */
const WORKFLOW = "task";

export interface ReviewerPartInput {
  copy: Copy;
  entries: PlantedEntry[];
  bases: Map<string, BaseInput>;
  runId: string;
  /** Extra environment of the model process; also where `AGENT_STACK_CLAUDE` is read. */
  env?: Record<string, string>;
  signal?: AbortSignal;
  /** Called before each call; the measure may abort the signal there (a limit). */
  before?: () => void;
  /** Called after each call with its record (the measure counts the cost). */
  after?: (call: CallRecord) => void;
}

interface Reviewer {
  step: string;
  name: string;
  role: Role;
}

interface Lines {
  first: number;
  last: number;
}

/** What the calls of the part share. */
interface Ctx {
  copy: Copy;
  deps: Deps;
  reviewer: Reviewer;
  slack: number;
  copyReal: string;
  signal: AbortSignal | undefined;
}

/** The role of a step, when the step names one that roles.json has. */
function rolesOfStep(roles: Map<string, Role>, s: Step): Reviewer[] {
  const role = roles.get(s.role ?? "");
  return s.role !== undefined && role !== undefined ? [{ step: s.step, name: s.role, role }] : [];
}

/** The step of `WORKFLOW` whose role writes nothing: the reviewer. */
function reviewerOf(repo: string): Reviewer {
  const board = loadBoard(repo).board;
  const roles = board?.roles ?? new Map<string, Role>();
  const steps = board?.workflows.get(WORKFLOW)?.steps ?? [];
  const roled = steps.flatMap((s): Reviewer[] => rolesOfStep(roles, s));
  const found = roled.find((r) => r.role.writes.length === 0);
  if (found === undefined) throw new RunError(`The workflow "${WORKFLOW}" has no step with a role that writes nothing, so there is no reviewer to measure.`, 1);
  return found;
}

/** The structured output of the newest `<n>-review.json` record of `callsDir`; undefined when there is none or it is unreadable. */
function lastOutput(callsDir: string): unknown {
  const numbers = readdirSync(callsDir)
    .map((name) => /^(\d+)-review\.json$/.exec(name)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
  if (numbers.length === 0) return undefined;
  try {
    const record: unknown = JSON.parse(readFileSync(join(callsDir, `${Math.max(...numbers)}-review.json`), "utf8"));
    return isRecord(record) && isRecord(record["result"]) ? record["result"]["structured_output"] : undefined;
  } catch {
    return undefined;
  }
}

const noAnswer = (reason: string, costUsd = 0, seconds = 0): CallRecord => ({ outcome: "no answer", note: reason, findings: [], otherCritical: 0, costUsd, seconds });

/** One call on the diff of the base commit with the defect planted. */
async function callOnce(ctx: Ctx, e: PlantedEntry, base: BaseInput, ask: { report: string; lines: Lines }): Promise<CallRecord> {
  const { report, lines } = ask;
  const started = Date.now();
  const answer: RoleAnswer = await ctx.deps.callRole({
    name: ctx.reviewer.name,
    step: ctx.reviewer.step,
    role: ctx.reviewer.role,
    task: { id: base.id, text: base.task, verify: base.verify },
    attempt: 1,
    feedback: null,
    base: `${base.commit}^`,
    report,
    ran: [],
    afterWriter: true,
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
  });
  const seconds = Math.round(Date.now() - started) / 1000;
  const costUsd = answer.call?.costUsd ?? 0;
  // `red` is an answer: the reviewer blocked. Its reason holds the text of the findings, so only the record is read.
  if (answer.kind !== "ok" && answer.kind !== "red") return noAnswer(`${answer.kind}: ${answer.reason}`, costUsd, seconds);
  const review = parseReview(lastOutput(ctx.copy.calls));
  if (typeof review === "string") return noAnswer(`the record of the call has no valid output: ${review}`, costUsd, seconds);
  const found = callOutcome(review.findings, { file: e.file, copy: ctx.copy.repo, copyReal: ctx.copyReal }, lines, ctx.slack);
  return { outcome: found.outcome, ...(found.note === undefined ? {} : { note: found.note }), findings: found.findings, otherCritical: found.otherCritical, costUsd, seconds };
}

/** Checks out the base commit and plants the defect: the planted lines, or the reason it cannot be done. */
function prepare(ctx: Ctx, e: PlantedEntry, base: BaseInput | undefined): Lines | string {
  if (base === undefined) return "the base is not known";
  if (!checkoutDetached(ctx.copy, base.commit)) return "the base commit cannot be checked out";
  const text = fileText(ctx.copy.repo, e);
  const lines = text === undefined ? undefined : plantedLines(text, e.find, e.replace);
  return lines !== undefined && plant(ctx.copy.repo, e) ? lines : "find is not exactly once in the file at the base commit";
}

/** One call of a defect, or `no answer` with the reason the defect could not be planted. */
function callFor(ctx: Ctx, e: PlantedEntry, planted: { base: BaseInput | undefined; lines: Lines | string }, withReport: boolean): Promise<CallRecord> {
  const { base, lines } = planted;
  if (typeof lines === "string" || base === undefined) return Promise.resolve(noAnswer(String(lines)));
  return callOnce(ctx, e, base, { report: withReport ? base.report : "", lines });
}

/** The two calls of defect number `n` (from 1), the one with the report first for an odd number. A defect the abort kept from both calls has no record. */
async function reviewDefect(ctx: Ctx, input: ReviewerPartInput, e: PlantedEntry, n: number): Promise<DefectRecord | undefined> {
  const base = input.bases.get(e.base);
  const planted = { base, lines: prepare(ctx, e, base) };
  const rec: DefectRecord = { id: e.id, type: e.type };
  const order: ("report" | "noReport")[] = n % 2 === 1 ? ["report", "noReport"] : ["noReport", "report"];
  for (const which of order) {
    input.before?.();
    // The hook may abort the signal (a limit); the compiler cannot see that.
    if ((ctx.signal as AbortSignal | undefined)?.aborted === true) break;
    const call = await callFor(ctx, e, planted, which === "report");
    rec[which] = call;
    input.after?.(call);
  }
  return rec.report === undefined && rec.noReport === undefined ? undefined : rec;
}

/** For each defect, in list order: two reviewer calls, the one with the report first for an odd number. */
export async function reviewerPart(input: ReviewerPartInput): Promise<DefectRecord[]> {
  const { copy, entries, runId, signal } = input;
  const deps = claudeRoles({ projectDir: copy.repo, runId, callsDir: copy.calls, ...(input.env === undefined ? {} : { env: input.env }) });
  const ctx: Ctx = { copy, deps, reviewer: reviewerOf(copy.repo), slack: plantedSettings(copy.repo).lineSlack, copyReal: realpathSync(copy.repo), signal };
  const out: DefectRecord[] = [];
  for (const [i, e] of entries.entries()) {
    if (signal?.aborted === true) break;
    const rec = await reviewDefect(ctx, input, e, i + 1);
    if (rec !== undefined) out.push(rec);
    restore(copy, copy.head);
  }
  return out;
}
