/** The writer part of the step `hidden`: a base copy at the review base, one call of acceptance-writer in it, and the store written from what it made. The copy goes at the end of every path. */
import { copyFileSync, existsSync, lstatSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dirtyPaths, git } from "../adapters/git/git.js";
import { makeBaseCopy, removeCopy } from "../adapters/git/temp-copy.js";
import type { Copy } from "../adapters/git/temp-copy.js";
import type { Role } from "../switchboard/types.js";
import type { CallInfo, Deps, Run, RoleAnswer, RoleRequest, StepResult } from "../runner/types.js";
import type { HiddenSettings } from "../switchboard/run-config.js";
import { ACCEPTANCE_WRITER } from "../switchboard/words.js";
import { refusal } from "./commands.js";
import { mapFiles } from "./hidden-map.js";
import { copyPrefix } from "./hidden-paths.js";
import { notChecked, writerPrompt } from "./hidden-prompt.js";
import { fillCommand, endOf, runIn } from "./hidden-result.js";
import { CHECKS_DIR, specHash, writeOutput } from "./hidden-store.js";
import { specAcIds } from "./spec-ids.js";
import type { FileEnd } from "./hidden-map.js";

export const NO_CHECK = "hidden: no hidden check was written";

export interface WriterInput {
  run: Run;
  stepName: string;
  /** The folder of the store of the story. */
  store: string;
  settings: HiddenSettings;
  prepare: string;
  key: string;
  story: { plan: string; spec: string };
  callRoleIn: NonNullable<Deps["callRoleIn"]>;
}

/** `stop`: the step ends with it. `call`: what the call of the role says about itself, kept in every case. */
export type Written = { stop: StepResult } | { call: CallInfo | undefined };

const callOf = (call: CallInfo | undefined): { call?: CallInfo } => (call === undefined ? {} : { call });

const stopOf = (outcome: StepResult["outcome"], reason: string, call?: CallInfo): { stop: StepResult } => ({ stop: { outcome, reason, ...callOf(call) } });

/** The stop of an answer that is not ok: `cost-limit` and `aborted` keep their names, every other kind is blocked. */
function stopOfAnswer(answer: Exclude<RoleAnswer, { kind: "ok" }>): { stop: StepResult } {
  const outcome = answer.kind === "cost-limit" || answer.kind === "aborted" ? answer.kind : "blocked";
  return stopOf(outcome, answer.reason, answer.call);
}

/** The files under `dir` that git shows as new or changed in the copy, relative to `dir`, with `/`. Regular files only. */
function changedFiles(repo: string, dir: string): string[] {
  const root = dir.replace(/^\.\//, "").replace(/\/+$/, "");
  const isFile = (p: string): boolean => existsSync(join(repo, p)) && lstatSync(join(repo, p)).isFile();
  return dirtyPaths(repo)
    .filter((p) => p.startsWith(`${root}/`) && isFile(p))
    .map((p) => p.slice(root.length + 1))
    .sort();
}

function put(store: string, rel: string, text: string): void {
  mkdirSync(dirname(join(store, rel)), { recursive: true });
  writeFileSync(join(store, rel), text);
}

/** The one call of the role: the first attempt, no feedback, with the money and the signal of the run. */
function requestOf(input: WriterInput, role: Role, copy: Copy): RoleRequest {
  const { run, settings, story } = input;
  return {
    name: ACCEPTANCE_WRITER,
    step: input.stepName,
    role,
    task: { id: run.job.task.id, text: writerPrompt({ spec: join(copy.repo, story.spec), dir: settings.dir }), verify: "" },
    attempt: 1,
    feedback: null,
    base: copy.head,
    ran: [],
    afterWriter: false,
    ...(run.money === undefined ? {} : { money: run.money }),
    ...(run.job.signal === undefined ? {} : { signal: run.job.signal }),
  };
}

/** Keeps the files of the copy under `hidden.dir` in `checks/` of the store. */
function keep(input: WriterInput, repo: string, kept: string[]): void {
  for (const rel of kept) {
    mkdirSync(dirname(join(input.store, CHECKS_DIR, rel)), { recursive: true });
    copyFileSync(join(repo, input.settings.dir, rel), join(input.store, CHECKS_DIR, rel));
  }
}

/** The red or interrupted `planted.prepare` of the base copy as a stop; null when it is empty or passed. */
async function prepareStop(input: WriterInput, repo: string): Promise<StepResult | null> {
  if (input.prepare.trim() === "") return null;
  const p = await runIn(input.run, repo, input.prepare);
  if (p.aborted === true) return { outcome: "aborted", reason: "`planted.prepare` was interrupted" };
  if (p.exit === 0 && p.timedOut !== true) return null;
  return { outcome: "blocked", reason: `hidden: the command planted.prepare failed in the base copy: ${p.timedOut === true ? "time limit" : `exit ${p.exit}`}` };
}

/** The mapped files in the base copy: the allow list first, then the prepare command, then each file; its output goes to `output/base/`. */
async function runBase(input: WriterInput, repo: string, mapped: string[]): Promise<{ stop: StepResult } | { base: Record<string, FileEnd> }> {
  const { run, store, settings } = input;
  for (const rel of mapped) {
    const refused = refusal(run.job.projectDir, fillCommand(settings, rel));
    if (refused !== null) return { stop: { outcome: "blocked", reason: `hidden: ${refused}` } };
  }
  const prepared = await prepareStop(input, repo);
  if (prepared !== null) return { stop: prepared };
  const base: Record<string, FileEnd> = {};
  for (const rel of mapped) {
    const r = await runIn(run, repo, fillCommand(settings, rel));
    if (r.aborted === true) return { stop: { outcome: "aborted", reason: `the hidden check ${rel} was interrupted` } };
    base[rel] = endOf(r);
    writeOutput(store, "base", rel, r.tail);
  }
  return { base };
}

/** Makes the base copy, calls the role once, keeps its files, runs them in the copy, and writes `complete` last. */
export async function writeStore(input: WriterInput): Promise<Written> {
  const { run, store, settings, story } = input;
  const dir = run.job.projectDir;
  const commit = run.job.reviewBase ?? run.base;
  const spec = git(dir, ["show", `${commit}:${story.spec}`]);
  if (!spec.ok) return stopOf("blocked", `hidden: the spec ${story.spec} cannot be read at ${commit.slice(0, 12)}: ${spec.stderr.trim()}`);
  const ids = specAcIds(spec.stdout);
  if (ids.length === 0) return stopOf("blocked", NO_CHECK);
  const role = run.roles.get(ACCEPTANCE_WRITER);
  if (role === undefined) return stopOf("blocked", `hidden: ${run.boardFiles.roles} has no role "${ACCEPTANCE_WRITER}"`);
  rmSync(store, { recursive: true, force: true });
  mkdirSync(join(store, "calls"), { recursive: true });
  const copy = makeBaseCopy(dir, commit, copyPrefix(input.key, story.plan, process.pid));
  try {
    const answer = await input.callRoleIn(copy.repo, join(store, "calls"))(requestOf(input, role, copy));
    if (answer.kind !== "ok") return stopOfAnswer(answer);
    const kept = changedFiles(copy.repo, settings.dir);
    keep(input, copy.repo, kept);
    put(store, "spec.sha256", `${specHash(spec.stdout)}\n`);
    put(store, "notes.json", JSON.stringify(notChecked(answer.report)));
    const mapped = mapFiles(kept, ids).map((m) => m.file);
    if (mapped.length === 0) return stopOf("blocked", NO_CHECK, answer.call);
    const ran = await runBase(input, copy.repo, mapped);
    if ("stop" in ran) return { stop: { ...ran.stop, ...callOf(answer.call) } };
    put(store, "base.json", JSON.stringify(ran.base));
    put(store, "complete", "");
    return { call: answer.call };
  } finally {
    removeCopy(copy);
  }
}
