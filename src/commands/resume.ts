/**
 * `agent-stack resume <run-id> [--comment "<text>"] [--allow-test <path>]... [--accept-norm "<reason>"]`: a stopped run of the
 * runner goes on, with the answer of a human. It prints what `start` prints. `--allow-test` and `--accept-norm` are for a
 * human at a terminal; so is a yes after a change of rule files (`Type yes:`).
 * Exit codes: 0 done, 3 stop (a human answers again), 1 refused or aborted.
 */
import { join } from "node:path";
import { claudeRoles } from "../roles/call-role.js";
import type { WallIo } from "../adapters/process/wall.js";
import { SECRET_FOLDERS } from "../claude/sandbox.js";
import { notAHuman, ownTerminal } from "../guards/human.js";
import { popupYes, ruleFileAlone, type Call } from "./resume-popup.js";
import { totalText } from "../journal/journal.js";
import { resumeLocked } from "../runner/lock.js";
import { jobOfState, prepareResume, type ResumePlan } from "../runner/resume-checks.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
import { STATE_FILE } from "../runner/state.js";
import { storyOfRun } from "../runner/story-state.js";
import type { Deps, StepLine } from "../runner/types.js";
import { askHuman } from "../utils/ask-human.js";
import { outOf } from "../utils/out-of.js";
import { shown } from "../utils/shown.js";
import { ending, signalOf, stepText } from "./line-output.js";

export interface ResumeOptions {
  /** An answer or an instruction for the roles. */
  comment?: string;
  /** Old test files this run may change; a human at a terminal. */
  allowTest?: string[];
  /** The broken norm is accepted, with a reason; a human at a terminal. */
  acceptNorm?: string;
  /** Dollars to add to the money limit of the run, as typed; a human at a terminal. */
  moreUsd?: string;
  /** The yes was given in the popup of Claude Code (the operator chat); no terminal is needed. */
  popup?: boolean;
  /** The changed rule files the popup yes goes on with; only with `popup`. */
  ruleFile?: string[];
}

export interface ResumeIo {
  projectDir?: string;
  out?: (line: string) => void;
  /** Extra environment of the roles; tests give the fake `claude` here. */
  env?: Record<string, string>;
  /** Tests give their own signal; else SIGINT and SIGTERM abort. */
  signal?: AbortSignal;
  /** Tests give fakes of keep awake, the process list and the load source; else the real ones. */
  machine?: Pick<Deps, "keepAwake" | "processes" | "load" | "env">;
  /** Test seam of the wall (home, platform, temp folder, environment). */
  wall?: Partial<WallIo>;
  /** The environment the check of a human reads; tests give their own. */
  human?: Record<string, string | undefined>;
  /** Is stdin a terminal; tests say. */
  tty?: boolean;
  /** Asks the human one question and gives the answer; tests give their own. */
  ask?: (question: string) => Promise<string>;
  /** Tests give their own roles. */
  deps?: Pick<Deps, "callRole" | "checkRole" | "callRoleIn"> | undefined;
}

const REFUSAL = "the run did not go on, and nothing is changed";

/** Lines of a refusal, as `start` prints one. */
const refusal = (reasons: string[]): string[] => [`refused: ${REFUSAL}`, ...reasons.map((r) => `- ${r}`)];

/** A change of rule files may be the reason of the stop: a human at a terminal goes on with a yes; with `--popup` the popup was the yes. Null when the human said yes. */
async function rulesYes({ id, options }: Call, files: string[], io: ResumeIo, out: (line: string) => void): Promise<string[] | null> {
  out("these rule files differ from the start of the run:");
  const names = files.map(shown);
  for (const f of names) out(`rule file: ${f}`);
  if (options.popup === true) return popupYes({ id, options }, files);
  if (notAHuman(io.human ?? process.env)) return [`${ownTerminal(`agent-stack resume ${id}`, io.human ?? process.env)} (a rule file changed: ${names.join(", ")})`];
  if ((io.tty ?? process.stdin.isTTY) !== true) return [`there is no terminal to ask in; a rule file changed (${names.join(", ")}): run agent-stack resume ${id} in your own terminal`];
  const answer = await (io.ask ?? askHuman)(`Go on with run ${id} and these rule files? Type yes: `);
  return answer.trim() === "yes" ? null : [`not confirmed: run ${id} did not go on; nothing is written`];
}

async function run(id: string, options: ResumeOptions, io: ResumeIo, out: (line: string) => void): Promise<0 | 1 | 3> {
  const dir = io.projectDir ?? process.cwd();
  const folder = join(WORKFLOW_RUNS_DIR, id);
  const env = io.env ? { env: io.env } : {};
  const callRoleIn: Deps["callRoleIn"] = (where, callsDir) => claudeRoles({ projectDir: where, runId: id, callsDir, ...env }).callRole;
  const roles = io.deps ?? { ...claudeRoles({ projectDir: dir, runId: id, callsDir: join(dir, folder, "calls"), ...env }), callRoleIn };
  const own = signalOf(io.signal);
  try {
    // `--rule-file` without `--popup` is refused first, before any check reads the run.
    const alone = ruleFileAlone(options);
    if (alone !== null) return fail(refusal([alone]), out);
    return await attempt({ id, options: { ...options, allowTest: options.allowTest ?? [] } }, { dir, folder, roles, io, signal: own.signal }, out);
  } finally {
    own.dispose();
  }
}

/** The checks, the yes to the changed rule files, and the go-on. */
async function attempt(call: Call, g: Going, out: (line: string) => void): Promise<0 | 1 | 3> {
  const { id, options } = call;
  const found = await prepareResume({ dir: g.dir, id, human: g.io.human ?? process.env, tty: (g.io.tty ?? process.stdin.isTTY) === true }, options, { ...g.roles, ...g.io.machine });
  if (found.kind === "refused") return fail(refusal(found.reasons), out);
  // With `--popup` the yes is checked also when no rule file changed: a `--rule-file` then names files that are not there.
  const no = found.plan.ruleFiles.length > 0 ? await rulesYes(call, found.plan.ruleFiles, g.io, out) : popupYes(call, []);
  if (no !== null) return fail(refusal(no), out);
  return await goOn(id, { ...found.plan, by: found.plan.by ?? "terminal" }, g, out);
}

function fail(lines: string[], out: (line: string) => void): 1 {
  for (const l of lines) out(l);
  return 1;
}

interface Going {
  dir: string;
  folder: string;
  roles: Pick<Deps, "callRole" | "checkRole" | "callRoleIn">;
  io: ResumeIo;
  signal: AbortSignal;
}

async function goOn(id: string, plan: ResumePlan, g: Going, out: (line: string) => void): Promise<0 | 1 | 3> {
  const job = { ...jobOfState(g.dir, plan.state), journal: join(g.dir, g.folder, "journal.jsonl"), stateFile: join(g.dir, g.folder, STATE_FILE), signal: g.signal };
  const seen: StepLine[] = [];
  const onStart = (warning: string): void => {
    out("NO GUARANTEES");
    out(`warning: ${warning}`);
  };
  const onStep = (l: StepLine): void => {
    seen.push(l);
    out(stepText(l));
  };
  const answer = await resumeLocked(job, { ...g.roles, ...g.io.machine, wall: { secretFolders: SECRET_FOLDERS, ...g.io.wall }, onWall: out, onStart, onStep }, plan);
  const end = ending(answer, join(g.folder, "journal.jsonl"), id, REFUSAL);
  for (const l of end.lines) out(l);
  if (seen.length > 0) out(totalText(seen));
  // A run of a story that is done goes on with the story, not with `accept`.
  const story = answer.kind === "done" ? storyOfRun(g.dir, id) : undefined;
  if (story !== undefined) out(`next: agent-stack story ${story}`);
  return end.code;
}

export async function resumeCommand(runId: string, options: ResumeOptions, io: ResumeIo = {}): Promise<0 | 1 | 3> {
  const out = outOf(io);
  try {
    return await run(runId, options, io, out);
  } catch (e) {
    out(`error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
