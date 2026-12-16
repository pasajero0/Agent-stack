/** Rules 2 to 8 of the switchboard: the checks that cross two places (a step and a role, a step and gates.json). */
import { hint } from "./suggest.js";
import type { Board, Pipeline, Role, Step, Warning } from "./types.js";
import { TASK_VERIFY, WRITE_WORDS } from "./words.js";

export interface Findings {
  mistakes: string[];
  /** Loud lines that do not fail the run. */
  warnings: Warning[];
}

interface Ctx {
  board: Board;
  pipeline: Pipeline;
  out: string[];
}

function kindRule(ctx: Ctx, s: Step, at: string): void {
  const hasRun = s.run !== undefined;
  if (s.role !== undefined && hasRun) ctx.out.push(`${at} has both role and run; keep one`);
  if (s.role === undefined && !hasRun && s.malformed !== true && s.step !== "commit") {
    ctx.out.push(`${at} has neither role nor run; give it one, only "commit" may have none`);
  }
}

function roleRule(ctx: Ctx, s: Step, at: string): void {
  const roles = ctx.board.roles;
  if (s.role !== undefined && roles !== null && !roles.has(s.role)) {
    ctx.out.push(`${at} uses the role "${s.role}"; ${ctx.board.files.roles} has: ${roles.size > 0 ? [...roles.keys()].join(", ") : "none"}`);
  }
}

function runRule(ctx: Ctx, s: Step, at: string): void {
  const names = [...ctx.board.commands.keys()];
  for (const r of s.run ?? []) {
    if (r === TASK_VERIFY || ctx.board.gatesProblem !== undefined) continue;
    const texts = ctx.board.commands.get(r);
    if (texts === undefined) {
      ctx.out.push(`${at} has run "${r}", which is not in gates.json → commands; it has: ${names.length > 0 ? names.join(", ") : "none"}`);
    } else if (!texts.some((t) => t.trim() !== "")) {
      ctx.out.push(`${at} has run "${r}", but commands.${r} in gates.json is empty; write the command, or remove "${r}" from the step`);
    }
  }
}

function backRule(ctx: Ctx, s: Step, at: string): void {
  if (s.onRed === undefined) return;
  const target = ctx.pipeline.steps.find((x) => x.step === s.onRed);
  if (target === undefined) ctx.out.push(`${at} goes back to "${s.onRed}", which is not a step of this pipeline`);
  else if (target.index >= s.index) {
    ctx.out.push(`${at} goes back to "${s.onRed}", which ${target.index === s.index ? "is the step itself" : "comes later"}`);
  }
}

function stepRules(ctx: Ctx, name: string, s: Step): void {
  const at = `${ctx.board.files.pipelines}: ${name}.steps[${s.index}]: step "${s.step}"`;
  kindRule(ctx, s, at);
  roleRule(ctx, s, at);
  runRule(ctx, s, at);
  backRule(ctx, s, at);
}

/** `generate` writes files and checks nothing: a command counts as a check when it is any other. The one place that says it. */
export const isCheck = (name: string): boolean => name !== "generate";

/** A role that writes code or tests; a role that writes only documentation is not one. The static rule and the end of a run both use it. */
export const writesCode = (role: Role | undefined): boolean => role?.writes.some((w) => w !== "docs") === true;

/** A step counts as a check when it runs a check. */
const checks = (s: Step): boolean => (s.run ?? []).some(isCheck);

/** The step that writes code with no checking `run` step after it. */
function unguarded(name: string, p: Pipeline, board: Board): Warning[] {
  return p.steps
    .filter((s) => s.role !== undefined && writesCode(board.roles?.get(s.role)))
    .filter((s) => !p.steps.some((x) => x.index > s.index && checks(x)))
    .map((s) => ({
      pipeline: name,
      step: s.index,
      text: `step "${s.step}" writes code; no check after "code": this pipeline has no guarantees`,
      short: `no check after "code":<br/>this pipeline has no guarantees`,
    }));
}

/** `attempts: 1` counts the first try, so an arrow back can never be used. */
function neverBack(name: string, p: Pipeline): Warning[] {
  const back = p.steps.find((s) => s.onRed !== undefined);
  if (p.attempts !== 1 || back === undefined) return [];
  const text = `attempts is 1, so the arrow back from "${back.step}" can never be used; attempts counts the first try, write 2 or more`;
  return [{ pipeline: name, step: back.index, text, short: `attempts is 1:<br/>the arrow back can never be used` }];
}

function gatesRule(board: Board, out: string[]): void {
  const needs = [...board.pipelines.values()].some((p) => p.steps.some((s) => (s.run ?? []).some((r) => r !== TASK_VERIFY)));
  if (board.gatesProblem !== undefined && needs) {
    out.push(`gates.json: ${board.gatesProblem}; the "run" names are checked against its "commands": write .claude/gates.json with a "commands" key`);
  }
}

function pipelineRules(ctxBoard: Board, name: string, p: Pipeline, out: string[]): void {
  const file = ctxBoard.files.pipelines;
  const seen = new Set<string>();
  for (const s of p.steps) {
    if (seen.has(s.step)) out.push(`${file}: ${name}.steps[${s.index}]: step "${s.step}" is there twice`);
    seen.add(s.step);
    stepRules({ board: ctxBoard, pipeline: p, out }, name, s);
  }
  if (p.steps.some((s) => s.onRed !== undefined) && !p.hasAttempts) {
    out.push(`${file}: ${name}: goes back on red but has no "attempts"; write a whole number from 1`);
  }
}

/** A word in `writes` that task-cycle does not know would let the role write nothing it can check. */
function writesRule(board: Board, out: string[]): void {
  for (const [name, role] of board.roles ?? []) {
    role.writes.forEach((w, i) => {
      if (WRITE_WORDS.some((x) => x === w)) return;
      out.push(`${board.files.roles}: ${name}.writes[${i}]: unknown word "${w}"; ${hint(w, WRITE_WORDS)}`);
    });
  }
}

export function checkRules(board: Board): Findings {
  const mistakes: string[] = [];
  const warnings: Warning[] = [];
  gatesRule(board, mistakes);
  writesRule(board, mistakes);
  for (const [name, p] of board.pipelines) {
    pipelineRules(board, name, p, mistakes);
    warnings.push(...unguarded(name, p, board), ...neverBack(name, p));
  }
  return { mistakes, warnings };
}
