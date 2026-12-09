/**
 * gate:spec-approve and its card. Spec flow branch: the human approves the committed spec here, not by a merge
 * (AC-87, AC-88; defer1 AC-4, AC-5, AC-11).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../../errors.js";
import { headSha } from "../../git.js";
import { A, decisionFacts, Facts, GateChanged, invalid, readLine, showCard } from "../card.js";
import { resumeHint, type Ctx, type StepHandler } from "../context.js";
import { criteriaOf, readSpec, specAcIds, specPath, stageTmp } from "../plan-file.js";
import { approveChanged, blobText, changeFacts, isReasonAnswer, isRestoreAnswer, restoreChanged, section, specBlob, specChanged, treeBlob } from "../spec-change.js";
import { criteriaChange, criteriaLine, replanTaskLines } from "../spec-criteria.js";
import { findingsFacts, readFindings } from "../spec-findings.js";
import { finishReplan, isReplanAnswer, replanChanged } from "../replan.js";
import { lastSpecReject, overBudgetReason, specBudget, stageOf } from "../spec-helpers.js";
import { ask, comment, NO_INPUT, recordGate } from "./common.js";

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
    f.add(criteriaLine(criteriaChange(blobText(ctx.projectDir, run.specApproved), md)));
    f.add(...replanTaskLines(ctx, stage));
    f.add(`after a: back to ${run.returnTo ?? "the run"} with the same plan`);
    f.add("after p: the plan role rebuilds the sub-tasks not done; then gate:plan-approve");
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
              { key: "a", word: "approve", follows: "text", label: "approve; the driver writes the ## Changes entry and commits the spec" },
              { key: "p", word: "replan", follows: "text", label: "approve, then rebuild the sub-tasks not done against the new spec" },
              { key: "r", word: "restore", follows: null, label: "restore the approved spec" },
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
export const specApproveGate: StepHandler = async (ctx) => {
  const { run, cfg } = ctx;
  const dir = ctx.projectDir;
  const stage = stageOf(run);
  const file = specPath(cfg, stage);
  const again = run.specApproved !== null;
  const missing = (): RunError => new RunError(`${file} is missing. Restore it, then ${resumeHint(run.id)}.`, 1);
  // defer1 AC-11: the gate shows the working-tree spec, so it must be there.
  if (!existsSync(join(dir, file))) throw missing();
  // replan1 AC-13: the driver died after step 2 of p: steps 3 to 6 run again, with no answer.
  if (run.replan?.finished === false) return finishReplan(ctx, stage);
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
    const s = readLine(ctx, a.trim());
    if (s === null) continue;
    const deciding = s === "a" || (again && (isReasonAnswer(s) || isRestoreAnswer(s) || isReplanAnswer(s))) || (!again && (s === "r" || s.startsWith("r ")));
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
    if (again && isReplanAnswer(s)) {
      // replan1 AC-2, AC-10: approve as a does, then replan; a refusal asks again at a terminal and changes nothing.
      const ev = replanChanged(ctx, stage, file, s);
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
        ? "Answer a <reason> (approve, same plan), p <reason> (approve and rebuild the sub-tasks not done), r (restore the approved spec) or c (cancel)."
        : "Answer a (approve), r (reject, then a comment) or c (cancel)."
    );
  }
};
