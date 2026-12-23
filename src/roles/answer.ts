/** What a role said, as the answer the runner reads. */
import { conflictText, isBlocking, parseImplement, parseReview, type Finding, type ImplementOutput, type ReviewOutput } from "./answer-parse.js";
import { REVIEW_NOTE } from "../switchboard/words.js";
import type { RoleAnswer } from "../runner/types.js";

const where = (f: Finding): string => (f.file === undefined ? "" : f.line === undefined ? ` (${f.file})` : ` (${f.file}:${f.line})`);
const ALSO_FOUND = "also found, these do not block; mend one only when it explains an item above or is a small change in the same place:";
const line = (f: Finding): string => `${f.severity}: ${f.text}${where(f)}`;

function writerAnswer(out: ImplementOutput): RoleAnswer {
  if (out.status === "BLOCKED") return { kind: "blocked", reason: out.report };
  if (out.status === "TEST_CONFLICT") return { kind: "old-test", reason: conflictText(out.conflict, []) };
  return { kind: "ok", commit: out.commit };
}

/** The tests a writer changed: a note each, so none gets lost. */
function writerWarnings(out: ImplementOutput): string[] {
  return (out.testChanges ?? []).map((c) => `changed an existing test: ${c.test} (${c.reason})`);
}

/** The notes of a review that do not block; they go to the journal. */
function readerWarnings(r: ReviewOutput): string[] {
  const notes = r.spec === "unclear" ? [`${REVIEW_NOTE}: the verdict on the spec is unclear`] : [];
  return [...notes, ...r.findings.filter((f) => f.severity !== "critical").map((f) => `${REVIEW_NOTE} ${line(f)}`)];
}

/** Red with the blocking items as text, or ok. `hasVerify`: with no verify command, "the verify does not prove" cannot block. */
function readerAnswer(r: ReviewOutput, hasVerify: boolean): RoleAnswer {
  if (!isBlocking(r, hasVerify)) return { kind: "ok" };
  const items = [
    ...(r.spec === "fail" ? ["spec: fail"] : []),
    ...(r.quality === "fail" ? ["quality: fail"] : []),
    ...(!r.verifyProves && hasVerify ? ["the verify does not prove the task"] : []),
    ...r.findings.filter((f) => f.severity === "critical").map(line),
  ];
  const more = [
    ...(r.spec === "unclear" ? ["the verdict on the spec is unclear"] : []),
    ...r.findings.filter((f) => f.severity !== "critical").map(line),
  ];
  const also = more.length === 0 ? [] : [ALSO_FOUND, ...more];
  return { kind: "red", reason: [...items, ...also].join("\n") };
}

export interface Said {
  answer: RoleAnswer;
  /** Notes that must not get lost. */
  warnings: string[];
  /** What the role asked a human; a reader asks none. */
  questions: string[];
  /** The report of a writer; null for a reader. */
  report: string | null;
}

/** What the output of a call says, or why it is not a usable answer. */
export function interpret(writer: boolean, output: unknown, hasVerify: boolean): Said | string {
  if (writer) {
    const out = parseImplement(output);
    return typeof out === "string" ? `schema: ${out}` : { answer: writerAnswer(out), warnings: writerWarnings(out), questions: out.needsHumanDecision, report: out.report };
  }
  const out = parseReview(output);
  return typeof out === "string" ? `schema: ${out}` : { answer: readerAnswer(out, hasVerify), warnings: readerWarnings(out), questions: [], report: null };
}
