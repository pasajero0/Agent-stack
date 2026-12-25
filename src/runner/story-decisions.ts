/**
 * The decisions, the questions and the review notes of the story report (onloop1 AC-6, AC-13): from the lines of each journal in their
 * order, the acceptance marks and `norms.json`. Pure facts, no text; `story-report-text.ts` writes the lines. Nothing here calls a model.
 */
import { existsSync } from "node:fs";
import { ACCEPTED_DIR, markPath, readMark } from "../guards/acceptance-mark.js";
import { NORMS_FILE, measureText, readAccepted, type AcceptedNorm } from "../guards/accepted-norms.js";
import { QUESTION_PREFIX } from "../journal/journal.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
import { isTexts, textsOf } from "../shared/is-texts.js";
import { isReviewNote } from "../switchboard/words.js";
import { isRecord } from "../utils/is-record.js";
import { shown } from "../utils/shown.js";
import type { Author, Decision, Note, Said } from "./story-report-types.js";

type Rec = Record<string, unknown>;

/** One run to read: its lines, and what the story knows of it besides its journal. */
export interface ScanRun {
  id: string;
  /** `spec`, `plan`, `task 1`, `the end run`, `the fix run`. */
  label: string;
  lines: Rec[];
  /** `--from` took the run out of the story. */
  forgotten: boolean;
  /** The words `the end run r-… followed` or `the fix run r-… followed`, when a later end run or fix run of the story that started came after this one; else null. */
  followed: string | null;
  /** The run has an acceptance mark that the report tells (the spec run and the plan run). */
  accepted: boolean;
}

export interface DecisionFacts {
  decisions: Decision[];
  notes: Note[];
  open: { questions: number; stops: number };
  /** What could not be read, or has a value that no word of the contract names. */
  problems: string[];
}

/** What a read of one report keeps: the folder, the problems, and `norms.json` once. */
interface Ctx {
  dir: string;
  bad: string[];
  norms: AcceptedNorm[] | null;
}

const journalFile = (id: string): string => `${WORKFLOW_RUNS_DIR}/${id}/journal.jsonl`;

const timeOf = (l: Rec): string | null => (typeof l["time"] === "string" ? l["time"] : null);

/** The author of an answer: `operator`; `human` for no `by` and for the words of a human; else `unknown`, and the value is told as a problem. */
function authorOf(by: unknown, humans: string[], what: string, ctx: Ctx): Author {
  if (by === undefined || (typeof by === "string" && humans.includes(by))) return "human";
  if (by === "operator") return "operator";
  ctx.bad.push(`${what} has the unknown author ${shown(JSON.stringify(by) ?? String(by))}`);
  return "unknown";
}

function normsOf(ctx: Ctx): AcceptedNorm[] {
  if (ctx.norms !== null) return ctx.norms;
  const read = readAccepted(ctx.dir);
  if ("why" in read) ctx.bad.push(read.why);
  ctx.norms = "entries" in read ? read.entries : [];
  return ctx.norms;
}

/** The entries of `norms.json` that this run made with this reason, each with its own author. */
function entriesOf(id: string, reason: string, ctx: Ctx): { text: string; by: Author }[] {
  return normsOf(ctx)
    .filter((e) => e.run === id && e.reason === reason)
    .map((e) => ({ text: measureText(e), by: authorOf(e.by, [], `${id}: an entry of ${NORMS_FILE}`, ctx) }));
}

const said = (kind: Said["kind"], by: Author, over: Partial<Said>): Said => ({ kind, by, text: "", paths: [], entries: [], ...over });

/** The things one decision of a yes line says. */
function decisionOf(d: Rec, by: Author, id: string, ctx: Ctx): Said[] {
  const { allowTest, acceptNorm, moreUsd, ruleFiles } = d;
  const out: Said[] = [];
  if (isTexts(allowTest)) out.push(said("allow", by, { paths: allowTest }));
  if (typeof acceptNorm === "string") out.push(said("norm", by, { text: acceptNorm, entries: isTexts(d["norms"]) ? d["norms"].map((text) => ({ text, by })) : entriesOf(id, acceptNorm, ctx) }));
  if (typeof moreUsd === "number") out.push(said("money", by, { text: `$${moreUsd.toFixed(2)}` }));
  if (isTexts(ruleFiles)) out.push(said("rules", by, { paths: ruleFiles }));
  return out;
}

/** A comment line or a yes line as what was decided. */
function saidOf(line: Rec, id: string, ctx: Ctx): Said[] {
  if (line["type"] === "comment") {
    const by = authorOf(line["by"], ["human"], `${id}: a comment line of ${journalFile(id)}`, ctx);
    return [said("comment", by, { text: typeof line["text"] === "string" ? line["text"] : "" })];
  }
  const by = authorOf(line["by"], ["popup", "terminal"], `${id}: a yes line of ${journalFile(id)}`, ctx);
  const list: unknown[] = Array.isArray(line["decisions"]) ? line["decisions"] : [];
  const each = list.map((d) => (isRecord(d) ? decisionOf(d, by, id, ctx) : []));
  const readable = each.flat();
  // A decision cannot be read when `decisions` is no list, or an element says nothing (no object, or no good key).
  if (Array.isArray(line["decisions"]) && each.every((s) => s.length > 0)) return readable;
  ctx.bad.push(`${id}: a yes line of ${journalFile(id)} has a decision that cannot be read`);
  return [...readable, said("unreadable", by, {})];
}

/** The lines after one answer line (or the start) and before the next answer line. */
interface Segment {
  answer: Rec | null;
  at: number;
  said: Said[];
  /** A comment line or a yes line stands here. */
  had: boolean;
  time: string | null;
}

interface Group {
  decision: Decision;
  time: string | null;
}

/** The word that closes a stop that has no comment line and no yes line. */
function endWord(run: ScanRun, at: number): string {
  if (run.lines.slice(at + 1).some((l) => l["type"] === "step" || l["type"] === "answer")) return "went on with no recorded answer";
  if (run.forgotten) return "forgotten by --from";
  return run.followed ?? "open";
}

const textOr = (v: unknown, other: string): string => (typeof v === "string" ? v : other);

/** The group of one segment: a stop with its answers, or the answers that follow no stop; none when there is nothing to tell. */
function groupOf(run: ScanRun, seg: Segment): Group[] {
  const { answer } = seg;
  const base = { run: run.id, label: run.label, said: seg.said };
  if (answer?.["kind"] === "stop") {
    const head = { kind: "stop" as const, name: textOr(answer["name"], "unknown"), reason: textOr(answer["reason"], ""), end: seg.had ? null : endWord(run, seg.at) };
    return [{ decision: { ...base, head }, time: timeOf(answer) ?? seg.time }];
  }
  if (!seg.had) return [];
  const word = answer?.["kind"] === "aborted" ? "aborted" : "ended with no answer line";
  return [{ decision: { ...base, head: { kind: "orphan", word } }, time: seg.time }];
}

/** The groups of one run, in the order of its journal. */
function groupsOf(run: ScanRun, ctx: Ctx): Group[] {
  const groups: Group[] = [];
  let seg: Segment = { answer: null, at: -1, said: [], had: false, time: null };
  run.lines.forEach((l, i) => {
    if (l["type"] === "answer") {
      groups.push(...groupOf(run, seg));
      seg = { answer: l, at: i, said: [], had: false, time: null };
    } else if (l["type"] === "comment" || l["type"] === "yes") {
      seg.said.push(...saidOf(l, run.id, ctx));
      seg.had = true;
      seg.time ??= timeOf(l);
    }
  });
  return [...groups, ...groupOf(run, seg)];
}

/** The mark of an accepted run as a group; a mark that is not there says nothing, and one that cannot be read is a problem. */
function markGroup(run: ScanRun, ctx: Ctx): Group[] {
  if (!existsSync(markPath(ctx.dir, run.id))) return [];
  const read = readMark(ctx.dir, run.id);
  if ("why" in read) {
    ctx.bad.push(`${run.id}: ${read.why}`);
    return [];
  }
  const by = authorOf(read.mark.by, ["popup", "terminal"], `${run.id}: its mark ${ACCEPTED_DIR}/${run.id}.json`, ctx);
  return [{ decision: { run: run.id, label: run.label, head: { kind: "accepted", by }, said: [] }, time: read.mark.time }];
}

/** The groups in the order of time; a group with no time takes the time of the one before it, and equal times keep their order. */
function ordered(groups: Group[]): Decision[] {
  let last = "";
  const keyed = groups.map((g, i) => {
    last = g.time ?? last;
    return { g, i, key: last };
  });
  return keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.i - b.i)).map((k) => k.g.decision);
}

const lastIndex = (lines: Rec[], type: string): number => lines.reduce((at, l, i) => (l["type"] === type ? i : at), -1);

/** The questions a line asks: the `questions` of an answer line, and the warnings with the prefix of a question. */
const askedIn = (l: Rec): string[] => [...(l["type"] === "answer" ? textsOf(l["questions"]) : []), ...textsOf(l["warnings"]).filter((w) => w.startsWith(QUESTION_PREFIX)).map((w) => w.slice(QUESTION_PREFIX.length))];

/**
 * The questions of a run, each once, and the review notes of its step lines, each once. A question is open when the last answer line
 * has it, or a step line after that answer line has it, and no comment line comes after. With no answer line each step line counts.
 */
function notesOf(run: ScanRun, ctx: Ctx): Note[] {
  const { lines } = run;
  const accepted = "mark" in readMark(ctx.dir, run.id);
  const lastAnswer = lastIndex(lines, "answer");
  const lastComment = lastIndex(lines, "comment");
  const asked = new Map<string, boolean>();
  lines.forEach((l, i) => {
    const counts = l["type"] === "answer" ? i === lastAnswer : l["type"] === "step" && i > lastAnswer;
    if (l["type"] !== "answer" && l["type"] !== "step") return;
    for (const q of askedIn(l)) asked.set(q, (asked.get(q) ?? false) || (counts && lastComment < i));
  });
  // Only the last step line of a `step` decides; step lines with no field `step` count as one step.
  const noteIn = (l: Rec): string[] => textsOf(l["warnings"]).filter(isReviewNote);
  const lastOfStep = new Map<unknown, Rec>();
  for (const l of lines) if (l["type"] === "step") lastOfStep.set(l["step"], l);
  const standing = new Set([...lastOfStep.values()].flatMap(noteIn));
  const notes = [...new Set(lines.filter((l) => l["type"] === "step").flatMap(noteIn))];
  const questionKind = (open: boolean): Note["kind"] => (!open ? "answered question" : accepted ? "question accepted with the run" : "open question");
  return [
    ...[...asked].map(([text, open]) => ({ kind: questionKind(open), run: run.id, text })),
    ...notes.map((text) => ({ kind: standing.has(text) ? ("review note" as const) : ("review note of an earlier attempt" as const), run: run.id, text })),
  ];
}

/** The decisions, the questions and the review notes of the runs, in the order given. May throw: `reportLine` catches. */
export function decisionFacts(dir: string, runs: ScanRun[]): DecisionFacts {
  const ctx: Ctx = { dir, bad: [], norms: null };
  const decisions = ordered(runs.flatMap((r) => [...groupsOf(r, ctx), ...(r.accepted ? markGroup(r, ctx) : [])]));
  const notes = runs.flatMap((r) => notesOf(r, ctx));
  const stops = decisions.filter((d) => d.head.kind === "stop" && d.head.end === "open").length;
  return { decisions, notes, open: { questions: notes.filter((n) => n.kind === "open question").length, stops }, problems: [...new Set(ctx.bad)] };
}
