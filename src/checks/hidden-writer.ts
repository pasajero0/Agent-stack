/** The writer part of the step `hidden`: a base copy at the review base, one call of acceptance-writer in it, and the store written from what it made. The copy goes at the end of every path. */
import { copyFileSync, existsSync, lstatSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { currentBranch, dirtyPaths, git } from "../adapters/git/git.js";
import { makeBaseCopy, removeCopy } from "../adapters/git/temp-copy.js";
import type { Copy } from "../adapters/git/temp-copy.js";
import type { Role } from "../switchboard/types.js";
import type { CallInfo, Deps, Run, RoleAnswer, RoleRequest, StepResult } from "../runner/types.js";
import type { HiddenSettings } from "../switchboard/run-config.js";
import { acquireLock, writeRunFile } from "../shared/run-mark.js";
import { ACCEPTANCE_WRITER } from "../switchboard/words.js";
import { refusal } from "./commands.js";
import { mapFiles } from "./hidden-map.js";
import { copyPrefix } from "./hidden-paths.js";
import { notChecked, writerPrompt } from "./hidden-prompt.js";
import { addCopyWall, dropCopyWall, fillCommand, prepareStop, runFiles } from "./hidden-result.js";
import { KEPT_DIR, specHash } from "./hidden-store.js";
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

/** A stop after the call of the role: the journal line of the step names the role, with the call if there is one. */
const calledStop = (outcome: StepResult["outcome"], reason: string, call?: CallInfo): { stop: StepResult } => ({ stop: { outcome, reason, role: ACCEPTANCE_WRITER, ...callOf(call) } });

/** The texts of the role stay in the store; the project gets the kind and the path of the file that holds them. */
const ANSWER_DIR = "answer";

/** What a call says about itself for the journal, without its warnings: they go into a file of the store. */
function quiet(store: string, call: CallInfo | undefined): CallInfo | undefined {
  if (call === undefined) return undefined;
  if (call.warnings.length > 0) put(store, `${ANSWER_DIR}/warnings.txt`, `${call.warnings.join("\n")}\n`);
  return { ...call, warnings: [] };
}

/** The stop of an answer that is not ok: `cost-limit` and `aborted` keep their names, every other kind is blocked, with its text in the store. */
function stopOfAnswer(store: string, answer: Exclude<RoleAnswer, { kind: "ok" }>): { stop: StepResult } {
  const call = quiet(store, answer.call);
  if (answer.kind === "cost-limit" || answer.kind === "aborted") return calledStop(answer.kind, answer.reason, call);
  put(store, `${ANSWER_DIR}/reason.txt`, `${answer.reason}\n`);
  return calledStop("blocked", `hidden: ${ACCEPTANCE_WRITER} stopped (${answer.kind}); its text is in ${join(store, ANSWER_DIR, "reason.txt")}`, call);
}

/** The mark of a live run in the base copy only: the lock and the run file, with the id the child gets as AGENT_STACK_RUN. */
function markLiveRun(repo: string, id: string): void {
  acquireLock(repo, id, process.pid);
  writeRunFile(repo, id, currentBranch(repo), "running");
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
    ...(run.wall === undefined ? {} : { wall: run.wall }),
  };
}

/** Keeps the files of the copy under `hidden.dir` in `kept/` of the store. */
function keep(input: WriterInput, repo: string, kept: string[]): void {
  for (const rel of kept) {
    mkdirSync(dirname(join(input.store, KEPT_DIR, rel)), { recursive: true });
    copyFileSync(join(repo, input.settings.dir, rel), join(input.store, KEPT_DIR, rel));
  }
}

/** The mapped files in the base copy: the allow list first, then the prepare command, then each file; its output goes to `output/base/`. */
async function runBase(input: WriterInput, repo: string, mapped: string[]): Promise<{ stop: StepResult } | { base: Record<string, FileEnd> }> {
  const { run, store, settings } = input;
  for (const rel of mapped) {
    const refused = refusal(run.job.projectDir, fillCommand(settings, rel));
    if (refused !== null) return { stop: { outcome: "blocked", reason: `hidden: ${refused}` } };
  }
  const prepared = await prepareStop(run, repo, input.prepare, { where: "base copy" });
  if (prepared !== null) return { stop: prepared };
  const ran = await runFiles(run, settings, mapped, { repo, dir: store, name: "base" });
  return "stop" in ran ? ran : { base: ran.ends };
}

/** Makes the base copy, calls the role once, keeps its files, runs them in the copy, and writes `complete` last. */
export async function writeStore(input: WriterInput): Promise<Written> {
  const { run, store, settings, story } = input;
  const dir = run.job.projectDir;
  const commit = run.job.reviewBase ?? run.base;
  const spec = git(dir, ["show", `HEAD:${story.spec}`]);
  if (!spec.ok) return stopOf("blocked", `hidden: the spec ${story.spec} cannot be read at HEAD: ${spec.stderr.trim()}`);
  const ids = specAcIds(spec.stdout);
  if (ids.length === 0) return stopOf("blocked", NO_CHECK);
  const role = run.roles.get(ACCEPTANCE_WRITER);
  if (role === undefined) return stopOf("blocked", `hidden: ${run.boardFiles.roles} has no role "${ACCEPTANCE_WRITER}"`);
  rmSync(store, { recursive: true, force: true });
  mkdirSync(join(store, "calls"), { recursive: true });
  const copy = makeBaseCopy(dir, commit, copyPrefix(input.key, story.plan, process.pid));
  try {
    const noWall = addCopyWall(run, copy.repo);
    if (noWall !== null) return stopOf("blocked", noWall);
    // The spec is the spec at HEAD; the code in the copy stays the code of the review base.
    mkdirSync(dirname(join(copy.repo, story.spec)), { recursive: true });
    writeFileSync(join(copy.repo, story.spec), spec.stdout);
    markLiveRun(copy.repo, run.job.task.id);
    const answer = await input.callRoleIn(copy.repo, join(store, "calls"))(requestOf(input, role, copy));
    if (answer.kind !== "ok") return stopOfAnswer(store, answer);
    const call = quiet(store, answer.call);
    const kept = changedFiles(copy.repo, settings.dir);
    keep(input, copy.repo, kept);
    put(store, "spec.sha256", `${specHash(spec.stdout)}\n`);
    put(store, "notes.json", JSON.stringify(notChecked(answer.report)));
    const mapped = mapFiles(kept, ids).map((m) => m.file);
    if (mapped.length === 0) return calledStop("blocked", NO_CHECK, call);
    const ran = await runBase(input, copy.repo, mapped);
    if ("stop" in ran) return { stop: { ...ran.stop, role: ACCEPTANCE_WRITER, ...callOf(call) } };
    put(store, "base.json", JSON.stringify(ran.base));
    put(store, "complete", "");
    return { call };
  } finally {
    dropCopyWall(run, copy.repo);
    removeCopy(copy);
  }
}
