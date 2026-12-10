/**
 * Gate cards: built once per gate, kept in the run file, printed for a person and given to a program as JSON.
 * Spec: docs/specs/v04/SPEC.md, Term "Gate card", Contract "Gate card", AC-68, AC-70.
 */
import { RunError } from "../../core/rules/errors.js";
import type { CardAnswer, CardGate, CardPrompt, GateCard } from "../../core/types/types.js";
import type { Ctx } from "../../adapters/run/context.js";
import { ask, NO_INPUT } from "./common.js";
import type { StepEvent } from "../../core/rules/transitions.js";

/** The longest one-line fact the terminal prints, `…` included (AC-68). */
const CUT = 100;

/** One sha256 for every source: the plan hash of AC-14 and the card source of AC-68 are the same. */
export { planSha256 as sha256 } from "../../adapters/run/plan-file.js";

/** A fact for the terminal: one-line facts longer than CUT are cut, unless kept or multi-line (AC-68). */
function shownFact(fact: string, keep: boolean): string {
  if (keep || fact.includes("\n") || fact.length <= CUT) return fact;
  return `${fact.slice(0, CUT - 1)}…`;
}

/** An answer as the card and the waiting line name it: the word first, then the letter: `accept (a)`. */
export const answerName = (a: CardAnswer): string => (a.word === undefined || a.word === a.key ? a.key : `${a.word} (${a.key})`);

const answerText = (a: CardAnswer): string => `${answerName(a)}${a.follows === null ? "" : ` <${a.follows}>`} — ${a.label}`;

/**
 * The one parser of a gate line: the answer's word (any case) or its letter, then the text. Returns the line in
 * its letter form (`retry fix it` → `r fix it`), so a gate reads a word as it reads the letter. A word the card
 * does not list is refused with the words it takes.
 */
export function readAnswer(line: string, answers: readonly CardAnswer[]): { line: string } | { refused: string } {
  const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(line);
  const tok = m?.[1];
  if (tok === undefined) return { line };
  const lower = tok.toLowerCase();
  const hit = answers.find((a) => a.word === lower && a.word !== a.key);
  if (hit !== undefined) return { line: m?.[2] === undefined || m[2] === "" ? hit.key : `${hit.key} ${m[2]}` };
  if (answers.some((a) => a.key === tok) || !/^[A-Za-z][A-Za-z-]+$/.test(tok)) return { line };
  return { refused: `"${tok}" is not an answer at this gate. It takes: ${answers.map(answerName).join(", ")}.` };
}

/** The answers of the kept card's first prompt: what the gate takes now (the card may be rebuilt while it waits). */
export const cardAnswers = (ctx: Ctx): readonly CardAnswer[] => ctx.run.card?.prompts[0]?.answers ?? [];

/** The gate's line through the parser, using the answers of the kept card; null when refused (the gate asked again or threw). */
function readLine(ctx: Ctx, line: string): string | null {
  const r = readAnswer(line, cardAnswers(ctx));
  if ("refused" in r) {
    invalid(ctx, r.refused);
    return null;
  }
  return r.line;
}

/** The card as the terminal shows it (AC-68). */
export function cardText(card: GateCard): string {
  const lines = [`━━ ${card.title} ━━`];
  card.facts.forEach((f, i) => {
    for (const l of shownFact(f, card.keep.includes(i)).split("\n")) lines.push(`  ${l}`);
  });
  const [first] = card.prompts;
  if (card.prompts.length === 1 && first !== undefined) {
    lines.push(`Needed from you: ${first.text}`);
    lines.push(`  ${first.answers.map(answerText).join(" · ")}`);
  } else if (card.prompts.length > 1) {
    lines.push("Needed from you: answer each prompt below. Enter accepts the default shown in [ ], c cancels.");
  }
  return lines.join("\n");
}

export interface CardInput {
  gate: CardGate;
  title: string;
  facts: string[];
  keep?: number[];
  prompts: CardPrompt[];
  source?: string | null;
  hint: string;
}

/**
 * Builds the card of the gate the run is at, keeps it in the run, and prints it (AC-68). Under `--answer` a gate
 * with no kept card (a run from an older driver) was never shown: the answer is refused until it is read.
 */
export function showCard(ctx: Ctx, input: CardInput): GateCard {
  const unseen = ctx.run.card === null || ctx.run.card.gate !== input.gate;
  const card: GateCard = {
    gate: input.gate,
    run: ctx.run.id,
    stage: ctx.run.stage,
    title: input.title,
    facts: input.facts,
    keep: input.keep ?? [],
    prompts: input.prompts,
    source: input.source ?? null,
    hint: input.hint,
  };
  ctx.run.card = card;
  ctx.out(cardText(card));
  if (unseen && ctx.answering) throw new GateChanged(input.hint);
  return card;
}

/** The human decisions as facts, kept whole (AC-32, AC-68). */
export function decisionFacts(ctx: Ctx): string[] {
  return ctx.run.humanDecisions.map((d) => `decision needed: ${d}`);
}

/** Adds facts, marking the ones the terminal never cuts. */
export class Facts {
  readonly list: string[] = [];
  readonly keep: number[] = [];
  add(...lines: string[]): this {
    this.list.push(...lines);
    return this;
  }
  whole(...lines: string[]): this {
    for (const l of lines) {
      this.keep.push(this.list.length);
      this.list.push(l);
    }
    return this;
  }
}

export const A = {
  approve: { key: "a", word: "approve", follows: null, label: "approve" },
  reject: { key: "r", word: "reject", follows: "text", label: "reject (a comment follows)" },
  cancel: { key: "c", word: "cancel", follows: null, label: "cancel" },
} as const satisfies Record<string, CardAnswer>;

/**
 * An answer the gate does not take. At a terminal the gate says why and asks again; under `--answer` it is a
 * refusal: nothing of the gate is applied and the run keeps waiting (AC-70).
 */
export function invalid(ctx: Ctx, why: string): void {
  if (ctx.answering) throw new RunError(`${why} The gate keeps waiting; nothing was applied.`, 1);
  ctx.out(why);
}

/** An answer with what must follow it: `<number>`, or `<reason>` / `<comment>` / `<command>` when the label names it, else `<text>`. */
function answerWithFollow(a: CardAnswer): string {
  if (a.follows === null) return answerName(a);
  const word = a.follows === "number" ? "number" : (/\b(reason|comment|command)\b/.exec(a.label)?.[1] ?? "text");
  return `${answerName(a)} <${word}>`;
}

/** The invalid text of a gate, built from its answers with the words the card shows: `Answer accept (a), reject (r) or cancel (c).` */
function answersText(answers: readonly CardAnswer[]): string {
  const names = answers.map(answerWithFollow);
  const last = names.pop();
  if (last === undefined) return "Answer one of the answers on the card.";
  return `Answer ${names.length === 0 ? last : `${names.join(", ")} or ${last}`}.`;
}

/**
 * The one answer loop of a gate: ask, read the line through the card's words, give it to `handle`. `handle` returns
 * the gate's event, 'again' (it said why itself; ask again), 'invalid' (print the answers text, ask again) or
 * `{ invalid: more }` (the answers text, then a line that says more than the list). `answersOf` may be a function:
 * a gate that rebuilds its card while it waits names the answers of the card shown now.
 * No input gives the no-input event.
 */
export async function answerLoop(
  ctx: Ctx,
  prompt: string,
  answersOf: readonly CardAnswer[] | (() => readonly CardAnswer[]),
  handle: (s: string) => Promise<StepEvent | "again" | "invalid" | { invalid: string }>
): Promise<StepEvent> {
  for (;;) {
    const a = await ask(ctx, prompt);
    if (a === null) return NO_INPUT;
    const s = readLine(ctx, a.trim());
    if (s === null) continue;
    const r = await handle(s);
    if (r === "again") continue;
    if (r === "invalid" || "invalid" in r) {
      const text = answersText(typeof answersOf === "function" ? answersOf() : answersOf);
      invalid(ctx, r === "invalid" ? text : `${text} ${r.invalid}`);
      continue;
    }
    return r;
  }
}

/**
 * The gate's inputs changed since its card was shown: the card is rebuilt. At a terminal the gate shows it and
 * asks again; under `--answer` the run keeps waiting with the new card and exits 1 (AC-68).
 */
export class GateChanged extends RunError {
  constructor(hint: string) {
    super(`The gate changed since its card was shown; read the card again: ${hint}`, 1);
    this.name = "GateChanged";
  }
}
