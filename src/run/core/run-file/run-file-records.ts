/** The checks of the records inside a run file: a task's check, a gate, an answer, a card, a step time, and the rest. */
import type { CleanupRecord, CleanupWhen } from "../types/types.js";
import type { RunEnv } from "../../adapters/env/env.js";
import { parseCell } from "../config/routing.js";
import { DEFER_LIMITS } from "../config/lists.js";
import {
  arr,
  bad,
  bool,
  count,
  gitId,
  int,
  isoTime,
  LIMITS,
  next,
  nonEmpty,
  obj,
  oneOf,
  str,
  strings,
  strOrNull,
} from "./run-file-fields.js";
import { loadValue } from "./run-file-load.js";
import type {
  AnswerBy,
  AnswerGround,
  AnswerRecord,
  CardAnswer,
  CardGate,
  CardPrompt,
  CheckResult,
  Replan,
  Deferred,
  VerifyChange,
  GateCard,
  GateRecord,
  MeasureName,
  MeasureResult,
  Measures,
  Mode,
  QuietStop,
  Role,
  StepTime,
} from "../types/types.js";

/** metrics2 D1: the values `--by` and `--ground` take, and a gate record may hold. */
export const ANSWER_BY: readonly AnswerBy[] = ["chat", "human"];
export const ANSWER_GROUND: readonly AnswerGround[] = ["policy", "human"];

export function check(v: unknown, f: string): CheckResult {
  const o = obj(v, f);
  return {
    cmd: str(o.cmd, f),
    exit: int(o.exit, f),
    skipped: bool(o.skipped, f),
    // A run file from before defect 56 has none.
    ...(o.firstExit === undefined ? {} : { firstExit: int(o.firstExit, f) }),
  };
}

export function deferred(v: unknown, f: string): Deferred {
  const o = obj(v, f);
  const reason = str(o.reason, f);
  if (reason.length < 1 || reason.length > 200) bad(f);
  return { reason, limitReason: oneOf(DEFER_LIMITS, o.limitReason, f), at: isoTime(o.at, f), patch: strOrNull(o.patch, f) };
}

export function verifyChange(v: unknown, f: string): VerifyChange {
  const o = obj(v, f);
  return { from: nonEmpty(o.from, f), to: nonEmpty(o.to, f), at: isoTime(o.at, f) };
}

/** replan1 AC-12: the replan marker; every bad part names `replan`. */
export function replanOf(v: unknown): Replan {
  const f = "replan";
  const o = obj(v, f);
  return {
    from: next(o.from, f),
    before: gitId(o.before, f),
    at: isoTime(o.at, f),
    task: strOrNull(o.task, f),
    patch: strOrNull(o.patch, f),
    finished: bool(o.finished, f),
  };
}

export function gate(v: unknown, f: string): GateRecord {
  const o = obj(v, f);
  const g: GateRecord = { gate: str(o.gate, f), at: str(o.at, f), decision: str(o.decision, f), comment: strOrNull(o.comment, f) };
  if (o.planSha256 !== undefined) {
    g.planSha256 = typeof o.planSha256 === "string" && /^[0-9a-f]{64}$/.test(o.planSha256) ? o.planSha256 : bad(`${f}.planSha256`);
  }
  if (o.asked !== undefined) g.asked = strings(o.asked, `${f}.asked`);
  if (o.reason !== undefined) g.reason = oneOf(LIMITS, o.reason, `${f}.reason`);
  if (o.head !== undefined) g.head = gitId(o.head, `${f}.head`);
  if (o.refused !== undefined) g.refused = strings(o.refused, `${f}.refused`);
  // metrics2 D1, AC-12: a run file from before the answer source has none; another value is a bad run file.
  if (o.by !== undefined) g.by = oneOf(ANSWER_BY, o.by, `${f}.by`);
  if (o.ground !== undefined) g.ground = oneOf(ANSWER_GROUND, o.ground, `${f}.ground`);
  return g;
}

export function answer(v: unknown, f: string): AnswerRecord {
  const o = obj(v, f);
  const rec: AnswerRecord = { question: str(o.question, f), answer: str(o.answer, f) };
  if (o.group !== undefined) {
    if (o.group !== "minor") bad(f);
    rec.group = "minor";
  }
  if (o.changed !== undefined) {
    if (o.changed !== true || rec.group !== "minor") bad(f);
    rec.changed = true;
  }
  return rec;
}

const CARD_GATES: readonly CardGate[] = ["answers", "spec-merge", "spec-approve", "plan-approve", "limit", "measure", "accept", "cleanup-off"];

/** The words of the current card definitions, by letter: for a card kept by an older driver, which has no word. */
const COMMON_WORDS: Readonly<Record<string, string>> = { a: "approve", r: "reject", c: "cancel" };
const GATE_WORDS: Readonly<Partial<Record<CardGate, Readonly<Record<string, string>>>>> = {
  accept: { a: "accept" },
  measure: { f: "fix", a: "accept" },
  "cleanup-off": { g: "go-on" },
  limit: { a: "allow", r: "retry", f: "limit", v: "fixed", d: "defer", e: "edit" },
};

/**
 * The word of an older answer by gate, prompt and letter. At spec-approve the same `r` is `reject` in the first
 * prompt and `restore` in the `again` prompt (the one that also offers `p`); `p` is `replan` there only.
 * A letter that cannot be told apart gets no word (the key stands for it, and the letter keeps working).
 */
function olderWord(gateName: CardGate, key: string, keys: readonly string[]): string {
  if (gateName === "spec-approve") {
    const again = keys.includes("p");
    if (key === "r") return again ? "restore" : "reject";
    if (key === "p") return again ? "replan" : key;
  }
  return GATE_WORDS[gateName]?.[key] ?? COMMON_WORDS[key] ?? key;
}

function cardAnswer(v: unknown, f: string, gateName: CardGate, keys: readonly string[]): CardAnswer {
  const o = obj(v, f);
  const follows = o.follows === null ? null : oneOf(["text", "number"] as const, o.follows, `${f}.follows`);
  const key = str(o.key, f);
  // A card kept by an older driver has no word: the current card definition gives it, else the key stands for it.
  const word = o.word === undefined ? olderWord(gateName, key, keys) : str(o.word, `${f}.word`);
  return { key, word, follows, label: str(o.label, f) };
}

function cardPrompt(v: unknown, f: string, gateName: CardGate): CardPrompt {
  const o = obj(v, f);
  const raw = arr(o.answers, `${f}.answers`, (x) => x);
  const keys = raw.map((x) => (typeof (x as { key?: unknown })?.key === "string" ? (x as { key: string }).key : ""));
  return {
    text: str(o.text, f),
    default: strOrNull(o.default, `${f}.default`),
    answers: arr(o.answers, `${f}.answers`, (x, g) => cardAnswer(x, g, gateName, keys)),
  };
}

/** The kept gate card (AC-68); a run file from before it has none. */
export function card(v: unknown, f: string): GateCard | null {
  if (v === undefined || v === null) return null;
  const o = obj(v, f);
  const gateName = oneOf(CARD_GATES, o.gate, `${f}.gate`);
  return {
    gate: gateName,
    run: str(o.run, `${f}.run`),
    stage: strOrNull(o.stage, `${f}.stage`),
    title: str(o.title, `${f}.title`),
    facts: strings(o.facts, `${f}.facts`),
    keep: arr(o.keep, `${f}.keep`, (x) => count(x, `${f}.keep`)),
    prompts: arr(o.prompts, `${f}.prompts`, (x, g) => cardPrompt(x, g, gateName)),
    source: strOrNull(o.source, `${f}.source`),
    hint: str(o.hint, `${f}.hint`),
  };
}

export function stepTime(v: unknown, f: string): StepTime {
  const o = obj(v, f);
  // F1: `measure` is the work entry of gate:measure; it is a step-times name only, never a `next`.
  const step: StepTime = { step: o.step === "measure" ? "measure" : next(o.step, `${f}.step`), start: str(o.start, `${f}.start`), end: strOrNull(o.end, `${f}.end`) };
  // Q1 load guard: a run file from before it has no load.
  if (o.load !== undefined) step.load = loadValue(o.load, `${f}.load`);
  return step;
}

const MEASURE_NAMES: readonly MeasureName[] = ["tests", "full", "health", "trace"];

export function measuresOf(v: unknown): Measures {
  const f = "measures";
  const o = obj(v, f);
  const final = o.final === null ? null : obj(o.final, `${f}.final`);
  return {
    source: nonEmpty(o.source, `${f}.source`),
    final: final === null ? null : { cmd: str(final.cmd, `${f}.final`), exit: int(final.exit, `${f}.final`), tail: str(final.tail, `${f}.final`) },
    results: arr(o.results, `${f}.results`, (x, g): MeasureResult => {
      const r = obj(x, g);
      return {
        name: oneOf(MEASURE_NAMES, r.name, g),
        cmd: str(r.cmd, g),
        exit: r.exit === null ? null : int(r.exit, g),
        skipped: bool(r.skipped, g),
        tail: str(r.tail, g),
        ...(r.reused === true ? { reused: true } : {}),
        ...(typeof r.reusedFrom === "string" && r.reusedFrom !== "" ? { reusedFrom: r.reusedFrom } : {}),
        ...(typeof r.coveredBy === "string" && r.coveredBy !== "" ? { coveredBy: r.coveredBy } : {}),
      };
    }),
  };
}

export function envOf(v: unknown): RunEnv {
  const o = obj(v, "env");
  return {
    platform: str(o.platform, "env"),
    release: str(o.release, "env"),
    node: str(o.node, "env"),
    agentStack: str(o.agentStack, "env"),
    claude: strOrNull(o.claude, "env"),
  };
}

const ROLES: readonly Role[] = ["clarify", "spec", "plan", "scout", "implement", "review"];

export function quietStop(v: unknown, f: string): QuietStop {
  const o = obj(v, f);
  return {
    role: oneOf(ROLES, o.role, f),
    ...(o.task === undefined ? {} : { task: str(o.task, f) }),
    at: isoTime(o.at, f),
    seconds: count(o.seconds, f),
  };
}

const CLEANUP_WHEN: readonly CleanupWhen[] = ["call", "check", "end", "resume", "load"];

export function cleanup(v: unknown, f: string): CleanupRecord {
  const o = obj(v, f);
  const n = count(o.count, f);
  const failed = count(o.failed, f);
  if (n === 0 || failed > n) bad(f);
  const killed = arr(o.killed, f, (x) => {
    const k = obj(x, f);
    return { name: str(k.name, f), ageSec: k.ageSec === null ? null : count(k.ageSec, f) };
  });
  if (killed.length > 20) bad(f);
  return { at: str(o.at, f), step: next(o.step, f), when: oneOf(CLEANUP_WHEN, o.when, f), count: n, failed, killed };
}

export function refusedOf(v: unknown): { what: string; cmd: string; why: string } {
  const o = obj(v, "refused");
  return { what: str(o.what, "refused"), cmd: str(o.cmd, "refused"), why: str(o.why, "refused") };
}

export function cellOf(v: unknown, mode: Mode): string | null {
  if (v === null) return null;
  return mode === "task" && typeof v === "string" && parseCell(v) !== null ? v : bad("cell");
}
