/**
 * Task mode: the spec step on `spec/<stage>` and gate:spec-merge; in spec flow `branch`, the spec step on the
 * run's branch and gate:spec-approve. Spec: docs/specs/v04/SPEC.md, "Task mode" table, AC-8, AC-10, AC-11,
 * AC-40, AC-42, AC-44, AC-47, AC-49, AC-54, AC-55, AC-85, AC-87, AC-88.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../errors.js";
import { baseRef, branchExists, checkout, commitPaths, createBranch, currentBranch, dirtyPaths, existsOnRef, git, headSha, normaliseHeader, restorePaths, slugify } from "../git.js";
import { specPrompt } from "../prompts.js";
import { parseClarify, parseSpecOut, type ClarifyOutput } from "../schemas.js";
import { writeRun } from "../store.js";
import type { GateRecord, RunConfig, RunFile } from "../types.js";
import { judgeCall } from "./call.js";
import { CommandRefused, driverCheck, resumeHint, type Ctx, type StepHandler } from "./context.js";
import { ask, comment, humanFeedback, NO_INPUT, recordGate } from "./gate-common.js";
import { A, decisionFacts, Facts, GateChanged, invalid, showCard } from "./card.js";
import { criteriaOf, readSpec, specAcIds, specPath, stageTmp } from "./plan-file.js";
import type { StepEvent } from "./transitions.js";
import { approveChanged, changeFacts, isReasonAnswer, isRestoreAnswer, restoreChanged, section, specBlob, specChanged, treeBlob } from "./spec-change.js";
import { boundsFeedback, checkRole, guardRole, requireBranch, requireClean, undoGit, undoOutside, under, withFeedback, type RoleMark } from "./role-bounds.js";
import { toLimit } from "./task-core.js";
import { commandName } from "./command.js";
import { clearReviewFiles, findingsFacts, readFindings, writeReviewFiles } from "./spec-findings.js";
import { readMapLines, scoutMapPath } from "./steps-scout.js";

/**
 * The spec size budget by the size confirmed at gate:answers. Why: run r-20261130-004515 (a task the human called
 * small) got a spec of 584 lines and 23 criteria, then a plan of 10 tasks; run r-20261129-131311 got 637 lines and
 * 34 criteria. The budget is soft: the driver never refuses a run for size; the spec-approve card shows it.
 */
export const SPEC_BUDGET = {
  task: { lines: 150, criteria: 8 },
  story: { lines: 300, criteria: 15 },
} as const;

/** The budget for a confirmed size; an epic or an unknown size has the story budget. */
export function specBudget(size: RunFile["size"]): { size: "task" | "story"; lines: number; criteria: number } {
  const s = size === "task" ? "task" : "story";
  return { size: s, ...SPEC_BUDGET[s] };
}

/** The reason line the spec role writes when it goes over the budget: `Over budget: <why>`. */
const overBudgetReason = (md: string): string | null => {
  const m = /^Over budget:[ \t]*(.*)$/m.exec(md);
  return m === null ? null : (m[1] ?? "").trim();
};

/** The stored clarify output; a run file without a valid one cannot go on. */
export function proposalOf(run: RunFile): ClarifyOutput {
  const p = parseClarify(run.proposal);
  if (typeof p === "string") throw new RunError(`Run ${run.id} has no valid clarify proposal (${p}); cancel it: ${commandName()} run --cancel ${run.id}.`, 1);
  return p;
}

export function stageOf(run: RunFile): string {
  if (run.stage === null) throw new RunError(`Run ${run.id} has no confirmed stage id; cancel it: ${commandName()} run --cancel ${run.id}.`, 1);
  return run.stage;
}

/**
 * The spec role may change only `<specsDir>/<stage>/`, `<adrDir>/` and the glossary file (AC-8); all are
 * normalised by loadRunConfig. The glossary is in bounds so a shared word lands in the spec's own commit.
 */
export function specInBounds(cfg: RunConfig, stage: string): (path: string) => boolean {
  return (p) => under(p, `${cfg.specsDir}/${stage}`) || under(p, cfg.adrDir) || (cfg.glossary !== "" && p === cfg.glossary);
}

/**
 * `.claude/bin/trace --terms <stage>` after the spec role (AC-59): its output when it exits 1, else null. A
 * missing trace, or another exit code (2: no spec, which AC-44 reports), is no check.
 */
async function termsProblem(ctx: Ctx, stage: string): Promise<string | null> {
  const bin = join(ctx.projectDir, ".claude", "bin", "trace");
  if (!existsSync(bin)) return null;
  // The stage id passed AC-7 (letters and digits), so it is one shell word.
  const r = await driverCheck(ctx, `.claude/bin/trace --terms ${stage}`, "trace");
  return r.exit === 1 ? r.tail.trim() : null;
}

/**
 * A branch this run creates from `from`: created on a clean tree, or checked out when this run already made
 * it (AC-55). One that exists and is not the run's is refused (AC-54).
 */
export function enterRunBranch(ctx: Ctx, name: string, from: string): "created" | "existing" {
  const { run } = ctx;
  const dir = ctx.projectDir;
  if (branchExists(dir, name)) {
    if (!run.createdBranches.includes(name)) {
      throw new RunError(`Branch ${name} already exists and this run did not create it. Delete or rename it (git branch -m ${name} <new name>), then ${resumeHint(run.id)}.`, 1);
    }
    if (currentBranch(dir) !== name) checkout(dir, name);
    return "existing";
  }
  requireClean(dir, `before creating ${name}`);
  createBranch(dir, name, from);
  run.createdBranches.push(name);
  return "created";
}

/** Runs the spec role on `spec/<stage>`, checks its bounds and commits the spec (AC-8, AC-40, AC-44). */
const specStep: StepHandler = async (ctx) => {
  const { run, cfg } = ctx;
  const dir = ctx.projectDir;
  const stage = stageOf(run);
  const title = proposalOf(run).stage.title;
  // AC-85: in spec flow branch the spec is committed on the run's own branch; no spec/<stage> is created.
  const branchFlow = run.specFlow === "branch";
  const name = branchFlow ? run.branch : `spec/${stage}`;
  const done: StepEvent = { type: branchFlow ? "spec-committed" : "spec-done" };
  const inBounds = specInBounds(cfg, stage);
  // AC-49: the undo below removes what is out of bounds, so nothing out of bounds may be there before the role.
  requireClean(dir, "before the spec role", inBounds);
  if (!branchFlow && !(currentBranch(dir) === name && run.createdBranches.includes(name))) {
    enterRunBranch(ctx, name, baseRef(dir, cfg.baseBranch));
  }
  run.branch = name;
  writeRun(dir, run);
  const header = normaliseHeader("docs", stage, `spec — ${title}`);
  // AC-55: a kill after the spec commit; the commit is not made again. After a spec-approve reject (AC-87) the
  // rejected spec commit has the same subject, so only a commit newer than the reject counts.
  const rejectedAt = lastSpecReject(run)?.head;
  if (git(dir, ["log", "-1", "--format=%s"]).stdout.trim() === header && (rejectedAt === undefined || headSha(dir) !== rejectedAt)) return done;

  // AC-52: the mark is the spec branch's HEAD, so the undo after the role cannot move another branch.
  requireBranch(ctx, name);
  const mark: RoleMark = { head: headSha(dir), branch: name };
  const file = specPath(cfg, stage);
  const base = specPrompt(dir, { stage, title, description: run.description, answers: run.answers, map: readMapLines(scoutMapPath(ctx)), budget: specBudget(run.size), stageFolder: stageTmp(stage) });
  const human = humanFeedback(run);
  let feedback: string | null = null;
  let last: string[] = [];
  for (let round = 0; round < 2; round++) {
    // AC-32: the denials of a call that is undone are dropped.
    const kept = run.humanDecisions.length;
    // F1: the findings and excerpts of an earlier spec attempt must not reach the spec-approve card.
    clearReviewFiles(dir, stage);
    const r = await guardRole(ctx, mark, () => judgeCall(ctx, "spec", (fb) => withFeedback(base, [human, feedback, fb]), parseSpecOut));
    if (r.kind === "fuse") {
      undoGit(ctx, mark);
      return toLimit(ctx, "fuse", "spec");
    }
    const { problems, outside } = checkRole(ctx, mark, inBounds);
    const missing = !existsSync(join(dir, file));
    if (missing) problems.push(`${file} does not exist; write the spec there`);
    else {
      let terms: string | null;
      try {
        terms = await termsProblem(ctx, stage);
      } catch (e) {
        // allow1 AC-10: a refused trace stops at gate:limit; a retry runs the spec step again on a tree it accepts.
        if (e instanceof CommandRefused) undoOutside(ctx, mark, outside);
        throw e;
      }
      if (terms !== null) problems.push(terms);
    }
    if (problems.length === 0) {
      const paths = dirtyPaths(dir).filter(inBounds);
      // AC-87: a re-run after a reject that left SPEC.md as it was commits nothing (a glossary or ADR edit
      // alone is undone); the card says so.
      if (branchFlow && rejectedAt !== undefined && !paths.includes(file)) {
        restorePaths(dir, "HEAD", paths);
        writeReviewFiles(dir, stage, r.value);
        run.humanDecisions.push(...r.value.needsHumanDecision);
        return done;
      }
      // review1 AC-2, AC-3: the accepted answer's review files go to the stage folder, which is not in bounds,
      // so the commit never holds them.
      writeReviewFiles(dir, stage, r.value);
      const c = commitPaths(dir, paths, header);
      if (!c.ok) {
        // AC-32: a resume re-runs the spec role, so this call's items would be shown twice.
        run.humanDecisions.length = kept;
        throw new RunError(`The spec commit was refused:\n${c.output.trim()}\nFix the cause and commit ${file} on ${name} as "${header}", then ${resumeHint(run.id)}.`, 1);
      }
      run.humanDecisions.push(...r.value.needsHumanDecision);
      return done;
    }
    undoOutside(ctx, mark, outside);
    if (missing && r.value.needsHumanDecision.length > 0) {
      // AC-57: the role asks instead of writing the spec; a blind re-run would ask again.
      run.humanDecisions.push(...r.value.needsHumanDecision);
      return toLimit(ctx, "decision", "spec");
    }
    run.humanDecisions.length = kept;
    last = problems;
    feedback = boundsFeedback("spec", problems);
    ctx.out(`spec: ${problems.join("; ")}.${round === 0 ? " Undone; running spec once more." : ""}`);
  }
  throw new RunError(`The spec role broke its bounds twice (${last.join("; ")}). The run stays at spec; ${resumeHint(run.id)} tries again.`, 1);
};

/**
 * Waits until the spec is on the base ref (exit 3 every time it is not, AC-10, AC-47); then creates
 * `<stage>-<slug>` from the base ref and goes to plan (AC-11).
 */
const specMergeGate: StepHandler = async (ctx) => {
  const { run, cfg } = ctx;
  const dir = ctx.projectDir;
  const stage = stageOf(run);
  const base = baseRef(dir, cfg.baseBranch);
  const file = specPath(cfg, stage);
  if (!existsOnRef(dir, base, file)) {
    const f = new Facts().add(`The spec is committed on spec/${stage}, but ${file} is not on ${base} yet.`);
    // AC-10, AC-47: with no origin/<base> the local merge is the approval, so a push would only confuse.
    f.whole(
      base === cfg.baseBranch
        ? `Review spec/${stage}, then approve it with a local merge: git checkout ${cfg.baseBranch} && git merge spec/${stage}; then ${resumeHint(run.id)}.`
        : `Push and merge it: git push -u origin spec/${stage}, open and merge the pull request into ${cfg.baseBranch}; then git fetch, and ${resumeHint(run.id)}.`
    );
    f.whole(...decisionFacts(ctx));
    showCard(ctx, { gate: "spec-merge", title: `Spec ${stage} is ready to review`, facts: f.list, keep: f.keep, prompts: [], hint: resumeHint(run.id) });
    return NO_INPUT;
  }
  const name = `${stage}-${slugify(proposalOf(run).stage.title)}`;
  const how = enterRunBranch(ctx, name, base);
  run.branch = name;
  if (how === "created" || run.baseCommit === null) run.baseCommit = headSha(dir);
  recordGate(ctx, "gate:spec-merge", "merged");
  return { type: "merged" };
};

/** The newest gate:spec-approve record, if it is a reject (AC-87). */
function lastSpecReject(run: RunFile): GateRecord | undefined {
  const g = [...run.gates].reverse().find((x) => x.gate === "gate:spec-approve");
  return g?.decision === "reject" ? g : undefined;
}

/** The first paragraph of a section, as one line. */
const firstParagraph = (lines: string[]): string => {
  const start = lines.findIndex((l) => l.trim() !== "");
  if (start < 0) return "";
  const end = lines.findIndex((l, i) => i > start && l.trim() === "");
  return lines.slice(start, end < 0 ? undefined : end).map((l) => l.trim()).join(" ");
};

/** The top-level `- ` items of a section, each as one line. */
const items = (lines: string[]): string[] => {
  const out: string[] = [];
  for (const l of lines) {
    if (/^- /.test(l)) out.push(l.slice(2).trim());
    else if (/^\s+\S/.test(l) && out.length > 0 && !/^\s+- /.test(l)) out[out.length - 1] += ` ${l.trim()}`;
  }
  return out;
};

/** The gate:spec-approve card (AC-87, AC-88). */
function specApproveCard(ctx: Ctx, stage: string, file: string, blob: string, again: boolean): Parameters<typeof showCard>[1] {
  const { run } = ctx;
  const md = readSpec(ctx.projectDir, ctx.cfg, stage);
  const f = new Facts().add(`spec: ${file} (on ${run.branch})`);
  const purpose = firstParagraph(section(md, "Purpose"));
  if (purpose !== "") f.add(`purpose: ${purpose}`);
  const lines = md.replace(/\n$/, "").split("\n").length;
  const ids = specAcIds(md);
  const b = specBudget(run.size);
  const over = lines > b.lines || ids.length > b.criteria;
  f.add(`size: ${lines} lines, ${ids.length} criteria; budget for a ${b.size}: ${b.lines} lines, ${b.criteria} criteria`);
  if (over) f.whole(`OVER BUDGET — the spec role says: ${overBudgetReason(md) || "(no reason given)"}`);
  const found = readFindings(ctx.projectDir, stage);
  if (found !== null) {
    const x = findingsFacts(found, stageTmp(stage));
    f.add(...x.facts);
    f.whole(...x.whole);
  } else {
    f.add("review: none — the spec role made no full pass");
  }
  for (const c of criteriaOf(md, ids)) f.add(c.split("\n")[0]?.trim() ?? c);
  for (const o of items(section(md, "Out of scope"))) f.add(`out of scope: ${o}`);
  if (again && run.specApproved !== null) {
    // defer1 AC-4: the change, committed or not, and its diff (at most 200 lines).
    const change = changeFacts(ctx.projectDir, file, run.specApproved, blob);
    f.add(change.stat);
    f.whole(change.diff);
    const entry = items(section(md, "Changes"))[0];
    if (entry !== undefined) f.whole(`newest ## Changes entry: ${entry}`);
    f.add(`after a: back to ${run.returnTo ?? "the run"} with the same plan`);
  }
  const rejected = lastSpecReject(run);
  if (!again && rejected?.head !== undefined && rejected.head === headSha(ctx.projectDir)) f.whole("the spec role changed nothing after your comment");
  f.whole(...decisionFacts(ctx));
  return {
    gate: "spec-approve",
    title: `Spec ${stage}: approve`,
    facts: f.list,
    keep: f.keep,
    prompts: [
      again
        ? {
            text: "approve the changed spec",
            default: null,
            answers: [
              { key: "a", follows: "text", label: "approve; the driver writes the ## Changes entry and commits the spec" },
              { key: "r", follows: null, label: "restore the approved spec" },
              A.cancel,
            ],
          }
        : { text: "approve the spec", default: null, answers: [A.approve, { ...A.reject, label: "reject (a comment follows; the spec is redone)" }, A.cancel] },
    ],
    source: blob,
    hint: resumeHint(run.id),
  };
}

/**
 * Spec flow branch: the human approves the committed spec here, not by a merge (AC-87). After a spec change it
 * comes back with `returnTo` set (AC-88): `a <reason>` commits the change, plain `a` takes a human commit with a
 * new `## Changes` entry, `r` restores the approved spec (defer1 AC-4, AC-5, AC-11).
 */
const specApproveGate: StepHandler = async (ctx) => {
  const { run, cfg } = ctx;
  const dir = ctx.projectDir;
  const stage = stageOf(run);
  const file = specPath(cfg, stage);
  const again = run.specApproved !== null;
  const missing = (): RunError => new RunError(`${file} is missing. Restore it, then ${resumeHint(run.id)}.`, 1);
  // defer1 AC-11: the gate shows the working-tree spec, so it must be there.
  if (!existsSync(join(dir, file))) throw missing();
  // The spec was put back as approved while the gate waited: nothing to approve again.
  if (again && !specChanged(ctx)) return { type: "reapproved" };
  const shown = (): string => {
    // defer1 AC-4: the card's source is the working-tree blob; the change need not be committed.
    const blob = treeBlob(dir, file);
    if (blob === null) throw missing();
    if (!again && specBlob(dir, file) === null) throw new RunError(`${file} is not on HEAD. Restore it, then ${resumeHint(run.id)}.`, 1);
    const kept = run.card;
    const changed = kept !== null && kept.gate === "spec-approve" && kept.source !== blob;
    showCard(ctx, specApproveCard(ctx, stage, file, blob, again));
    if (changed && ctx.answering) throw new GateChanged(resumeHint(run.id));
    return blob;
  };
  let blob = shown();
  for (;;) {
    const a = await ask(ctx, "spec> ");
    if (a === null) return NO_INPUT;
    const s = a.trim();
    const deciding = s === "a" || (again && (isReasonAnswer(s) || isRestoreAnswer(s))) || (!again && (s === "r" || s.startsWith("r ")));
    if (deciding && treeBlob(dir, file) !== blob) {
      // The spec changed while the gate waited: show the new one before any decision (AC-68).
      blob = shown();
      continue;
    }
    if (again && (s === "a" || isReasonAnswer(s))) {
      // defer1 AC-4, AC-11: a refusal asks again at a terminal and changes no file.
      const ev = approveChanged(ctx, stage, file, s);
      if (ev !== null) return ev;
      continue;
    }
    // defer1 AC-5: the approved spec back into the file; a refused commit exits 1 (AC-11).
    if (again && isRestoreAnswer(s)) return restoreChanged(ctx, stage, file, s);
    if (s === "a") {
      recordGate(ctx, "gate:spec-approve", "approve");
      run.specApproved = specBlob(dir, file);
      run.baseCommit = headSha(dir);
      return { type: "approve" };
    }
    if (s === "c") {
      recordGate(ctx, "gate:spec-approve", "cancel");
      return { type: "cancel" };
    }
    if (!again && (s === "r" || s.startsWith("r "))) {
      const c = await comment(ctx, s);
      if (c === null) return NO_INPUT;
      recordGate(ctx, "gate:spec-approve", "reject", c, { head: headSha(dir) });
      return { type: "reject" };
    }
    invalid(
      ctx,
      again
        ? "Answer a <reason> (approve; the driver writes the ## Changes entry and commits the spec), r (restore the approved spec) or c (cancel)."
        : "Answer a (approve), r (reject, then a comment) or c (cancel)."
    );
  }
};

export const specHandlers = { spec: specStep, "gate:spec-merge": specMergeGate, "gate:spec-approve": specApproveGate };
