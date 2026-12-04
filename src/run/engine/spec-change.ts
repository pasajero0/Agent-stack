/**
 * Spec flow branch: has the approved spec changed, and how gate:spec-approve approves or restores the change (v04
 * AC-88; defer1 Contract "Spec change", AC-4, AC-5, AC-11). Apart from steps-spec.ts so that implement and the gates can ask
 * without importing the spec step.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RunError } from "../errors.js";
import { commitPaths, git, headSha, normaliseHeader } from "../git.js";
import { invalid } from "./card.js";
import { resumeHint } from "./context.js";
import type { Ctx } from "./context.js";
import { CONTROL } from "./defer.js";
import { recordGate } from "./gates/common.js";
import { isRecord } from "../../utils/is-record.js";
import { criterionText } from "../prompts.js";
import type { RunTask } from "../types.js";
import { parsePlan, specAcIds, specPath, tasksPath } from "./plan-file.js";
import type { StepEvent } from "./transitions.js";

/** The git blob id of a file at HEAD, or null when HEAD has none. */
export function specBlob(dir: string, file: string): string | null {
  const r = git(dir, ["rev-parse", "--verify", "--quiet", `HEAD:${file}`]);
  return r.ok ? r.stdout.trim() : null;
}

/**
 * The blob id of the working-tree file (`git hash-object -w`, so a diff can read it), or null when the file is
 * missing. It is the gate:spec-approve card's source: an edit while the gate waits rebuilds the card.
 */
export function treeBlob(dir: string, file: string): string | null {
  if (!existsSync(join(dir, file))) return null;
  const r = git(dir, ["hash-object", "-w", "--", file]);
  return r.ok ? r.stdout.trim() : null;
}

/**
 * True when spec flow is branch, the spec was approved, and the spec now differs from that approval — committed
 * or not. Quick runs and merge-flow runs never change here.
 */
export function specChanged(ctx: Ctx): boolean {
  const { run } = ctx;
  if (run.mode !== "task" || run.specFlow !== "branch" || run.specApproved === null || run.stage === null) return false;
  const file = specPath(ctx.cfg, run.stage);
  return specBlob(ctx.projectDir, file) !== run.specApproved || !git(ctx.projectDir, ["diff", "--quiet", "HEAD", "--", file]).ok;
}

/** A blob's text, or "" when it cannot be read. */
export const blobText = (dir: string, blob: string): string => {
  const r = git(dir, ["cat-file", "-p", blob]);
  return r.ok ? r.stdout : "";
};

/**
 * The lines of a `## <name>` section, up to the next `## ` heading. The heading matches by its start, as
 * gates-lib.sh changes_section does (`/^## Changes/`), so the driver and spec-gate read the same section.
 */
export function section(md: string, name: string): string[] {
  const lines = md.split("\n");
  const i = lines.findIndex((l) => l.startsWith(`## ${name}`));
  if (i < 0) return [];
  const out: string[] = [];
  for (const l of lines.slice(i + 1)) {
    if (/^## /.test(l)) break;
    out.push(l);
  }
  return out;
}

/** Plain `a` after a change: the human committed it with a new `## Changes` entry, and nothing is uncommitted. */
export function recordedChange(dir: string, file: string, approved: string): boolean {
  if (!git(dir, ["diff", "--quiet", "HEAD", "--", file]).ok) return false;
  const now = specBlob(dir, file);
  if (now === null) return false;
  return section(blobText(dir, approved), "Changes").join("\n") !== section(blobText(dir, now), "Changes").join("\n");
}

/** The longest diff the card shows, in lines (defer1 Contract "Spec change"). */
const MAX_DIFF = 200;
export const MAX_REASON = 120;

/**
 * The card facts of a change: the size line, then the diff of the approved blob against the working-tree blob,
 * from its first hunk, at most MAX_DIFF lines.
 */
export function changeFacts(dir: string, file: string, approved: string, tree: string): { stat: string; diff: string } {
  const stat = git(dir, ["diff", "--numstat", approved, tree]).stdout.trim().split(/\s+/);
  const uncommitted = git(dir, ["diff", "--quiet", "HEAD", "--", file]).ok ? "no" : "yes";
  const all = git(dir, ["diff", "--no-color", "--no-ext-diff", approved, tree]).stdout.replace(/\n$/, "").split("\n");
  const start = all.findIndex((l) => l.startsWith("@@"));
  const body = start < 0 ? [] : all.slice(start);
  const shown = body.slice(0, MAX_DIFF);
  if (body.length > MAX_DIFF) shown.push(`… ${body.length - MAX_DIFF} more lines`);
  return {
    stat: `changed since the approval: +${stat[0] || "0"} −${stat[1] || "0"} lines; uncommitted: ${uncommitted}`,
    diff: ["diff since the approval:", ...(shown.length > 0 ? shown : ["(no difference in the working tree)"])].join("\n"),
  };
}

/** The AC ids added, changed and removed between two spec texts (replan1 Terms "Criteria change"). */
export interface CriteriaChange {
  added: string[];
  changed: string[];
  removed: string[];
}

/** A criterion's text with each whitespace run as one space and the ends trimmed. */
const normalised = (md: string, id: string): string => criterionText(md, id).replace(/\s+/g, " ").trim();

/** The criteria change from the approved spec text to the new one; ids come from `specAcIds`. */
export function criteriaChange(before: string, after: string): CriteriaChange {
  const old = specAcIds(before);
  const now = specAcIds(after);
  return {
    added: now.filter((id) => !old.includes(id)),
    changed: now.filter((id) => old.includes(id) && normalised(before, id) !== normalised(after, id)),
    removed: old.filter((id) => !now.includes(id)),
  };
}

/** The `criteria:` card line (replan1 Contract "Changed-spec card"); empty groups are left out. */
export function criteriaLine(c: CriteriaChange): string {
  const parts = [
    c.added.length > 0 ? `added ${c.added.join(", ")}` : "",
    c.changed.length > 0 ? `changed ${c.changed.join(", ")}` : "",
    c.removed.length > 0 ? `removed ${c.removed.join(", ")}` : "",
  ].filter((p) => p !== "");
  return parts.length === 0 ? "criteria: none added, changed or removed" : `criteria: ${parts.join(" · ")}`;
}

/** The sub-task ids of the stage's tasks.json, in plan order; empty when it is missing or unreadable. */
function planIds(dir: string, stage: string): string[] {
  const file = tasksPath(dir, stage);
  if (!existsSync(file)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!isRecord(raw) || !Array.isArray(raw.tasks)) return [];
    return raw.tasks.flatMap((t: unknown) => (isRecord(t) && typeof t.id === "string" ? [t.id] : []));
  } catch {
    return [];
  }
}

/** The plan sub-tasks of a changed spec: those not done and not deferred, and the deferred ones, in plan order. */
function planState(ctx: Ctx, stage: string): { notDone: string[]; deferred: string[] } {
  const { tasks } = ctx.run;
  const rec = (id: string): RunTask | undefined => tasks.find((t) => t.id === id);
  const plan = planIds(ctx.projectDir, stage);
  const ids = plan.length > 0 ? plan : tasks.filter((t) => !/^F\d+$/.test(t.id)).map((t) => t.id);
  return {
    notDone: ids.filter((id) => rec(id)?.deferred === undefined && (rec(id)?.commit ?? null) === null),
    deferred: ids.filter((id) => rec(id)?.deferred !== undefined),
  };
}

/** The plan sub-tasks that are not done and not deferred, in plan order (replan1 Contract). */
export const notDoneIds = (ctx: Ctx, stage: string): string[] => planState(ctx, stage).notDone;

/**
 * The sub-task lines of a changed-spec card: `not done`, then `deferred (kept)` and `fix not done (kept)` when there
 * is one. Done means the run-file record has a commit; a fix sub-task (F<k>) is never in `not done`.
 */
export function replanTaskLines(ctx: Ctx, stage: string): string[] {
  const { tasks } = ctx.run;
  const { notDone, deferred } = planState(ctx, stage);
  const fixes = tasks.filter((t) => /^F\d+$/.test(t.id) && t.commit === null && t.deferred === undefined).map((t) => t.id);
  return [
    `not done: ${notDone.length > 0 ? notDone.join(", ") : "none"}`,
    ...(deferred.length > 0 ? [`deferred (kept): ${deferred.join(", ")}`] : []),
    ...(fixes.length > 0 ? [`fix not done (kept): ${fixes.join(", ")}`] : []),
  ];
}

/** The refusal when the stage's tasks.json does not cover the changed spec; null when it does or is not there. */
function planProblem(ctx: Ctx, stage: string, md: string): string | null {
  const file = tasksPath(ctx.projectDir, stage);
  if (!existsSync(file)) return null;
  const r = parsePlan(readFileSync(file, "utf8"), md, false);
  if (typeof r !== "string") return null;
  const m = /^no task covers (.+) of the spec$/.exec(r);
  const why = m === null ? `${r}. Fix tasks.json` : `no task covers ${m[1] ?? ""} of the spec. Remove the criterion, answer p <reason> to rebuild the sub-tasks not done`;
  return `The changed spec cannot be approved with this plan: ${why}, or cancel.`;
}

/** Today as YYYY-MM-DD, local time. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The spec with `entry` right after the `## Changes` heading and one blank line, or with the section added at the end. */
function withEntry(md: string, entry: string): string {
  const lines = md.split("\n");
  const i = lines.findIndex((l) => l.startsWith("## Changes"));
  if (i < 0) return `${md.replace(/\n+$/, "")}\n\n## Changes\n\n${entry}\n`;
  const rest = lines.slice(i + 1);
  if (rest[0]?.trim() === "") rest.shift();
  const out = [...lines.slice(0, i + 1), "", entry, ...rest].join("\n");
  return out.endsWith("\n") ? out : `${out}\n`;
}

/**
 * Records the gate decision, writes `text` into the spec file and, with a `header`, commits only the spec file. A
 * refused commit takes the record back, puts the file and its index entry back, and exits 1 (AC-11).
 */
function writeSpec(ctx: Ctx, file: string, decision: string, comment: string | null, text: (before: string) => string, header: string | null): void {
  const { run } = ctx;
  const dir = ctx.projectDir;
  const path = join(dir, file);
  const before = readFileSync(path, "utf8");
  const staged = git(dir, ["ls-files", "-s", "--", file]).stdout;
  const decisions = run.humanDecisions;
  recordGate(ctx, "gate:spec-approve", decision, comment);
  writeFileSync(path, text(before));
  if (header === null) return;
  const c = commitPaths(dir, [file], header);
  if (!c.ok) {
    run.gates.pop();
    run.humanDecisions = decisions;
    if (staged.trim() === "") git(dir, ["reset", "-q", "--", file]);
    else git(dir, ["update-index", "--index-info"], staged);
    writeFileSync(path, before);
    run.status = "waiting";
    throw new RunError(`The spec commit was refused:\n${c.output.trim()}\nFix the cause, then ${resumeHint(run.id)}.`, 1);
  }
}

/**
 * Records `decision`, writes the `## Changes` entry and commits only the spec file; the reason reaches git as argv
 * (AC-4, AC-11). `p` records `replan` here (replan1 Contract).
 */
export function commitReason(ctx: Ctx, stage: string, file: string, reason: string, decision = "approve"): void {
  const entry = `- ${today()} — ${reason} (approved at gate:spec-approve, run ${ctx.run.id})`;
  writeSpec(ctx, file, decision, reason, (before) => withEntry(before, entry), normaliseHeader("docs", stage, `spec — ${reason}`));
}

/**
 * The spec file is never task work (Contract): after `a` or `r` the open task (task base set, no commit, not
 * deferred) gets HEAD as its base, so implement neither undoes a spec commit nor counts it as the task's.
 */
export function rebaseOpenTask(ctx: Ctx): void {
  const head = headSha(ctx.projectDir);
  for (const t of ctx.run.tasks) if (t.taskBase !== null && t.commit === null && t.deferred === undefined) t.taskBase = head;
}

/** True for `r` alone or `r` and text at gate:spec-approve. */
export const isRestoreAnswer = (s: string): boolean => /^r(\s|$)/.test(s);

/**
 * `r` at gate:spec-approve after a change (defer1 AC-5): records `restore` (the text after r is its comment) and
 * writes the approved blob back into the spec file. If HEAD's spec differs from it (the human committed the change),
 * the restore is committed as `docs(<stage>): restore the approved spec`; else the index entry goes back to HEAD.
 */
export function restoreChanged(ctx: Ctx, stage: string, file: string, answer: string): StepEvent {
  const { run } = ctx;
  const dir = ctx.projectDir;
  const approved = run.specApproved;
  if (approved === null) throw new Error("gate:spec-approve: no approved spec to restore");
  const blob = git(dir, ["cat-file", "blob", approved]);
  if (!blob.ok) throw new RunError(`The approved spec (blob ${approved.slice(0, 7)}) cannot be read: ${blob.stderr.trim()}. Fix the cause, then ${resumeHint(run.id)}.`, 1);
  const comment = answer.slice(1).trim();
  const committed = specBlob(dir, file) !== approved;
  writeSpec(ctx, file, "restore", comment === "" ? null : comment, () => blob.stdout, committed ? normaliseHeader("docs", stage, "restore the approved spec") : null);
  if (!committed) git(dir, ["reset", "-q", "--", file]);
  rebaseOpenTask(ctx);
  return { type: "reapproved" };
}

/** True for `a` and text: the answer approves a changed spec with a reason, valid or not. */
export const isReasonAnswer = (s: string): boolean => /^a\s/.test(s);

/**
 * `a <reason>` or plain `a` at gate:spec-approve after a change (defer1 AC-4). A refusal (AC-11) goes through the
 * gate's invalid answer: null at a terminal, no file changed.
 */
export function approveChanged(ctx: Ctx, stage: string, file: string, answer: string): StepEvent | null {
  const { run } = ctx;
  const dir = ctx.projectDir;
  const approved = run.specApproved;
  if (approved === null) throw new Error("gate:spec-approve: no approved spec to change");
  const reason = isReasonAnswer(answer) ? answer.slice(1).trim() : null;
  if (reason !== null && (reason.length > MAX_REASON || CONTROL.test(reason))) {
    invalid(ctx, `The reason must be one line of at most ${MAX_REASON} characters.`);
    return null;
  }
  if (reason === null && !recordedChange(dir, file, approved)) {
    invalid(ctx, "Answer a and one line on why the spec changed; the driver writes the ## Changes entry and commits the spec.");
    return null;
  }
  const problem = planProblem(ctx, stage, readFileSync(join(dir, file), "utf8"));
  if (problem !== null) {
    invalid(ctx, problem);
    return null;
  }
  if (reason === null) recordGate(ctx, "gate:spec-approve", "approve");
  else commitReason(ctx, stage, file, reason);
  run.specApproved = specBlob(dir, file);
  rebaseOpenTask(ctx);
  return { type: "reapproved" };
}

/**
 * Back to gate:spec-approve, then to the step or gate that found the change. The change need not be committed:
 * the gate shows it and `a <reason>` commits it (defer1 AC-4).
 */
export function toSpecApprove(ctx: Ctx): StepEvent {
  ctx.run.returnTo = ctx.run.next;
  ctx.out(`The spec changed since its approval; approve it again before ${ctx.run.next}.`);
  return { type: "spec-changed" };
}
