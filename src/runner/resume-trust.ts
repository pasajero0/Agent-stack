/**
 * What `agent-stack resume` trusts the state file for. The state is a file of the run folder, and a role can write there, so
 * nothing in it may give what only a human may give. It is trusted for the place of the run (the step) and for facts that git
 * can check (the base, the commits of the run). The decisions of a human (an old test that may change, a norm that is
 * accepted) are in `.agents/accepted/`, never in the state. The numbers of the attempts are cut to what the pipeline allows.
 */
import { git } from "../run/adapters/git/git.js";
import { resolveCommit } from "../guards/acceptance-mark.js";
import type { RunState } from "./state.js";

/** The step at the saved index has the saved name; the index after the last step has no name. */
export function stepProblem(state: RunState, steps: readonly { step: string }[]): string | null {
  if (state.at === steps.length && state.step === null) return null;
  const here = steps[state.at];
  if (Number.isInteger(state.at) && here !== undefined && here.step === state.step) return null;
  const found = here === undefined ? "no such step" : `the step ${here.step}`;
  return `the state says the run waits at step ${state.at} (${state.step ?? "none"}), and the pipeline has ${found} there; the switchboard changed, or the state is not the state of this run`;
}

const lines = (text: string): string[] => text.split("\n").filter((l) => l !== "");

/**
 * The base of the state is a commit, an ancestor of the last commit, and the commits between them are exactly the commits
 * that the records of the run say it made. `hidden`: a commit that a kill hid from the state (the last commit is then that one).
 */
export function baseProblem(dir: string, state: RunState, hidden: string | null): string | null {
  const base = resolveCommit(dir, state.base);
  const last = resolveCommit(dir, hidden ?? state.lastCommit);
  const also = hidden === null ? [] : [hidden];
  if (base === null || last === null) return `the base ${state.base.slice(0, 40)} or the last commit of the state is not a commit of this repository; the state is not the state of this run`;
  if (!git(dir, ["merge-base", "--is-ancestor", base, last]).ok) return `the base ${base.slice(0, 7)} of the state is not an ancestor of the last commit ${last.slice(0, 7)}; the state is not the state of this run`;
  const real = new Set(lines(git(dir, ["rev-list", `${base}..${last}`]).stdout));
  const made = new Set([...state.records.flatMap((r) => r.commit ?? []), ...also]);
  const same = real.size === made.size && [...made].every((c) => real.has(c));
  return same ? null : `the commits between the base ${base.slice(0, 7)} and ${last.slice(0, 7)} are not the commits of the records of the run; the base or the records of the state are not those of this run`;
}

/** The cap of attempts never gives more than the attempts of the pipeline after the attempt of the state, and the attempt is at least 1. */
export function capOf(state: RunState, attempts: number): { attempt: number; cap: number } {
  const attempt = Math.max(1, state.attempt);
  return { attempt, cap: Math.min(state.attemptCap, attempt + attempts) };
}
