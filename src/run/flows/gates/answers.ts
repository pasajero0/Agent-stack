/**
 * gate:answers (stage id, epic split) and the stage-id helpers it and the clarify step share. Spec:
 * docs/specs/v04/SPEC.md, AC-6, AC-7, AC-9, AC-48, AC-68.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../../core/rules/errors.js";
import { baseRef, branchExists, existsOnRef, git } from "../../adapters/git/git.js";
import { SIZES, type Size } from "../../core/config/lists.js";
import type { ClarifyOutput } from "../../core/rules/schemas.js";
import { runDir } from "../../core/run-file/store.js";
import type { AnswerRecord } from "../../core/types/types.js";
import { A, decisionFacts, Facts, invalid, showCard, type CardInput } from "../../blocks/gate/card.js";
import { commandName } from "../../core/config/command.js";
import { resumeHint, type Ctx, type StepHandler } from "../../adapters/run/context.js";
import { proposalOf } from "../planner/spec-helpers.js";
import type { StepEvent } from "../../core/rules/transitions.js";
import { ask, NO_INPUT, recordGate } from "../../blocks/gate/common.js";

/** Where spec folders count as taken: the base ref, or HEAD in spec flow branch (AC-7, AC-85). */
const specRef = (ctx: Ctx): string => (ctx.run.specFlow === "branch" ? "HEAD" : baseRef(ctx.projectDir, ctx.cfg.baseBranch));

/** Stage ids in use: spec folders on the base ref and `spec/*` branches, sorted (AC-48). */
export function usedStageIds(ctx: Ctx): string[] {
  const dir = ctx.projectDir;
  const base = specRef(ctx);
  const lines = (out: string): string[] => out.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  // Folders only (-d): a README.md in the specs folder is not an id.
  const tree = git(dir, ["ls-tree", "-d", "--name-only", `${base}:${ctx.cfg.specsDir}`]);
  // spec/A5/wip takes A5 too: git cannot create spec/A5 next to it.
  const branches = lines(git(dir, ["for-each-ref", "--format=%(refname:lstrip=3)", "refs/heads/spec/"]).stdout).map(
    (b) => b.split("/")[0] ?? b
  );
  return [...new Set([...(tree.ok ? lines(tree.stdout) : []), ...branches])].sort();
}

/**
 * The id the gate offers when no proposal passes AC-7 (AC-48): the letters of the id in use with the highest
 * number, and the next number in the same width; `A1` when none is in use.
 */
export function offeredStageId(used: string[]): string {
  let best: { letters: string; n: number; width: number } | null = null;
  for (const id of used) {
    const m = /^([A-Za-z]+)([0-9]+)$/.exec(id);
    if (!m || m[1] === undefined || m[2] === undefined) continue;
    const n = Number(m[2]);
    if (best === null || n > best.n) best = { letters: m[1], n, width: m[2].length };
  }
  if (best === null) return "A1";
  return `${best.letters}${String(best.n + 1).padStart(best.width, "0")}`;
}

/** A free id that passes AC-7, counting up from the offered one. */
function freeStageId(ctx: Ctx, used: string[]): string {
  const first = offeredStageId(used);
  const m = /^([A-Za-z]+)([0-9]+)$/.exec(first);
  const letters = m?.[1] ?? "A";
  const width = m?.[2]?.length ?? 1;
  for (let n = Number(m?.[2] ?? 1), i = 0; i < 1000; n++, i++) {
    const id = `${letters}${String(n).padStart(width, "0")}`;
    if (stageIdProblem(ctx, id) === null) return id;
  }
  throw new RunError("No free stage id found; type one at the gate.", 1);
}

/** The stage-id characters: letters, digits, ".", "_" and "-", not starting with "." (AC-7, AC-9). */
const stageIdChars = (id: string): boolean => /^[A-Za-z0-9._-]+$/.test(id) && !id.startsWith(".");

/** Why `id` cannot be the stage id (AC-7), or null when it can. */
export function stageIdProblem(ctx: Ctx, id: string): string | null {
  const dir = ctx.projectDir;
  // AC-48: one plain reason; the pattern check below would refuse any other character anyway.
  if (!stageIdChars(id)) return "it must be letters then digits, like A1";
  const m = new RegExp(ctx.cfg.stagePattern).exec(`${id}-x`);
  if (!m || m[1] !== id) {
    return "it must be letters then digits, like A1";
  }
  const base = specRef(ctx);
  const specDir = `${ctx.cfg.specsDir}/${id}`;
  if (existsOnRef(dir, base, specDir)) return `${specDir}/ already exists on ${base}`;
  if (branchExists(dir, `spec/${id}`)) return `branch spec/${id} already exists`;
  const nested = git(dir, ["for-each-ref", "--count=1", "--format=%(refname:short)", `refs/heads/spec/${id}/`]).stdout.trim();
  if (nested !== "") return `branch ${nested} exists, so git cannot create spec/${id}`;
  return null;
}

/** The gate:answers card: each question with its recommended answer, the size and the stage id (AC-6, AC-48, AC-68). */
function answersCard(ctx: Ctx, p: ClarifyOutput, stageId: string): CardInput {
  const f = new Facts().add(`Description: ${ctx.run.description}`, `Proposed: size ${p.size}, stage ${p.stage.id} — ${p.stage.title}`);
  for (const s of p.split ?? []) f.add(`  part ${s.id}: ${s.goal}`);
  p.questions.forEach((q, i) => f.add(`Q${i + 1}: ${q.text} [recommended: ${q.recommended}]`));
  f.whole(...p.minor.map((m, i) => `m${i + 1}: ${m.text} [recommended: ${m.recommended}]`));
  if (p.bigger !== undefined) f.whole(`bigger than stated: ${p.bigger}`);
  f.whole(...decisionFacts(ctx));
  const cancel = [A.cancel];
  const minorPrompt: CardInput["prompts"] =
    p.minor.length === 0
      ? []
      : [
          {
            text: "minor answers: m<n> and your answer on one line changes one, repeat for more; Enter keeps the other recommendations",
            default: "",
            answers: [
              ...p.minor.map((_, i) => ({ key: `m${i + 1}`, word: `m${i + 1}`, follows: "text" as const, label: `change minor answer ${i + 1} (same line)` })),
              A.cancel,
            ],
          },
        ];
  return {
    gate: "answers",
    title: "Questions before the spec",
    facts: f.list,
    keep: f.keep,
    prompts: [
      ...p.questions.map((q) => ({ text: q.text, default: q.recommended, answers: cancel })),
      ...minorPrompt,
      { text: "size", default: p.size, answers: [...SIZES.map((x) => ({ key: x, word: x, follows: null, label: x })), A.cancel] },
      // AC-9: with epic this prompt is not read, so its answer would be an extra one (AC-70).
      { text: "stage id (read only for task or story)", default: stageId, answers: cancel },
    ],
    hint: resumeHint(ctx.run.id),
  };
}

/** One shell word: single quotes, a `'` as `'\''`; newlines become spaces so the command stays one line. */
const quote = (s: string): string => `'${s.replace(/[\r\n]+/g, " ").replace(/'/g, "'\\''")}'`;

/**
 * AC-9: split.md in the run folder and one command per part; the run then finishes. A part whose id fails the
 * stage-id characters gets no command (it would be pasted into a shell), only a note.
 */
function writeSplit(ctx: Ctx, p: ClarifyOutput): void {
  const all = p.split ?? [];
  const parts = all.filter((s) => stageIdChars(s.id));
  const dropped = all.filter((s) => !stageIdChars(s.id));
  // The parts start as this run did: `run story`, or `run plan` (ADR 0016).
  const start = `${commandName()} run ${ctx.run.mode}`;
  const cmds = parts.map((s) => `${start} --stage ${s.id} ${quote(s.goal)}`);
  const body = [
    `# Epic split — ${p.stage.title}`,
    "",
    `Description: ${ctx.run.description}`,
    "",
    ...(parts.length > 0
      ? parts.flatMap((s, i) => [`- **${s.id}**: ${s.goal}`, `  \`${cmds[i] ?? ""}\``])
      : [`No usable split was proposed. Split the work by hand and start each part with ${start} --stage <id> "<goal>".`]),
    ...dropped.map((s) => `- dropped: the proposed id ${JSON.stringify(s.id)} is not a valid stage id (letters, digits, ".", "_", "-"); goal: ${s.goal}`),
    "",
  ].join("\n");
  const file = join(runDir(ctx.projectDir, ctx.run.id), "split.md");
  writeFileSync(file, body);
  ctx.out(`Epic: the split is in ${file}. Start each part as its own run:`);
  for (const c of cmds) ctx.out(`  ${c}`);
  if (dropped.length > 0) ctx.out(`  (${dropped.length} part(s) with an invalid id dropped; see split.md)`);
}

/** `c` or the word `cancel` (any case) cancels at every prompt of this gate. */
const isCancel = (s: string): boolean => s === "c" || s.toLowerCase() === "cancel";

/** The size words task, story, epic, in any case. */
const sizeOf = (s: string): Size | undefined => SIZES.find((x) => x === s.toLowerCase());

/** gate:answers: per question, then the size, then the stage id (AC-6, AC-7, AC-9, AC-48). */
export const answersGate: StepHandler = async (ctx) => {
  const { run } = ctx;
  const p = proposalOf(run);
  // AC-48: the default is always a valid id, so Enter never loops on a failed one. A resume starts from the
  // id the card showed (AC-68).
  const kept = run.card?.gate === "answers" ? (run.card.prompts.at(-1)?.default ?? null) : null;
  let id = kept ?? run.stagePrefill ?? p.stage.id;
  const first = stageIdProblem(ctx, id);
  if (first !== null) {
    ctx.out(`Stage id ${id} cannot be used: ${first}.`);
    id = id !== p.stage.id && stageIdProblem(ctx, p.stage.id) === null ? p.stage.id : freeStageId(ctx, usedStageIds(ctx));
  }
  showCard(ctx, answersCard(ctx, p, id));
  const cancel = (): StepEvent => {
    recordGate(ctx, "gate:answers", "cancel");
    return { type: "cancel" };
  };
  const answers: AnswerRecord[] = [];
  for (const [i, q] of p.questions.entries()) {
    ctx.out(`Q${i + 1}: ${q.text} [recommended: ${q.recommended}]`);
    // Gate input: the prompt itself says what Enter does, so a reply meant for another prompt is not typed over it.
    const a = await ask(ctx, `answer ${i + 1} (Enter = recommended, or type your own)> `);
    if (a === null) return NO_INPUT;
    const s = a.trim();
    if (isCancel(s)) return cancel();
    answers.push({ question: q.text, answer: s === "" ? q.recommended : s });
  }
  if (p.minor.length > 0) {
    // grill1 Contract: m<n> lines until Enter; a later line replaces an earlier one; equal text still counts as changed.
    const typed = new Map<number, string>();
    ctx.out("Minor answers: Enter keeps every recommendation; m<n> and your answer on one line changes one.");
    for (;;) {
      const a = await ask(ctx, "minor> ");
      if (a === null) return NO_INPUT;
      const s = a.trim();
      if (s === "") break;
      if (isCancel(s)) return cancel();
      const m = /^m([1-9][0-9]*)[ \t]+(.+)$/.exec(s);
      if (m?.[1] !== undefined && m[2] !== undefined) {
        const n = Number(m[1]);
        if (n <= p.minor.length) {
          typed.set(n, m[2]);
          continue;
        }
        invalid(ctx, `There is no minor question m${m[1]}; type m1 to m${p.minor.length}, or Enter to keep the rest.`);
        continue;
      }
      const bare = /^m([1-9][0-9]*)$/.exec(s);
      if (bare) invalid(ctx, `m${bare[1]} needs an answer after the number.`);
      else invalid(ctx, "Type m<n> and your answer, Enter to keep the rest, or c to cancel.");
    }
    p.minor.forEach((q, i) => {
      const t = typed.get(i + 1);
      answers.push(t === undefined ? { question: q.text, answer: q.recommended, group: "minor" } : { question: q.text, answer: t, group: "minor", changed: true });
    });
  }
  let size: Size = p.size;
  for (;;) {
    ctx.out(`Size [${size}]: Enter keeps it, or type task, story or epic`);
    const a = await ask(ctx, "size> ");
    if (a === null) return NO_INPUT;
    const s = a.trim();
    if (isCancel(s)) return cancel();
    const picked = s === "" ? size : sizeOf(s);
    if (picked !== undefined) {
      size = picked;
      break;
    }
    invalid(ctx, "Answer task, story or epic.");
  }
  if (size === "epic") {
    run.answers = answers;
    run.size = size;
    // Recorded first: under --answer an extra answer refuses the gate before split.md is written (AC-70).
    recordGate(ctx, "gate:answers", "epic");
    writeSplit(ctx, p);
    return { type: "epic" };
  }
  for (;;) {
    ctx.out(`Stage id [${id}]: Enter keeps it, or type a new one`);
    const a = await ask(ctx, "stage> ");
    if (a === null) return NO_INPUT;
    const s = a.trim();
    if (isCancel(s)) return cancel();
    if (s === "") break;
    const why = stageIdProblem(ctx, s);
    if (why === null) {
      id = s;
      break;
    }
    invalid(ctx, `Stage id ${s} cannot be used: ${why}. Type another one, or Enter for ${id}.`);
  }
  run.answers = answers;
  run.size = size;
  run.stage = id;
  recordGate(ctx, "gate:answers", "confirm");
  return { type: "answered" };
};
