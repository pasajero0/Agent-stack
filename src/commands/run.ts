/** `agent-stack run`: thin wiring over src/run/engine. Exit codes 0 / 3 / 1 (docs/specs/v04/SPEC.md, "CLI"). */
import {
  abortOnSignals,
  cancelRun,
  resumeRun,
  startRun,
  statusRun,
  watchRun,
  type ExitCode,
} from "../run/flows/runner/index.js";
import { fstatSync } from "node:fs";
import { statsRun } from "../run/reports/stats/run.js";
import { commandName } from "../run/core/config/command.js";
import type { ProcessIo } from "../run/adapters/process/proc-list.js";
import { CELLS } from "../run/core/config/routing.js";
import { show } from "../shared/routing-check.js";
import { ANSWER_BY, ANSWER_GROUND } from "../run/core/run-file/run-file-records.js";
import { staleBuildWarning } from "../run/adapters/env/stale-build.js";
import type { AnswerSource } from "../run/core/types/types.js";
import { outOf } from "../utils/out-of.js";
import { commitMetrics } from "./metrics-end.js";

const CELL_TASK_ONLY = "--cell applies to run task only.";
const QUICK_RENAMED = "run quick is renamed: use run task";

export interface RunOptions {
  /** `true` for the flag alone, a run id when one is given. */
  resume?: string | boolean;
  status?: string | boolean;
  cancel?: string | boolean;
  /** `--watch`: the run live (AC-82). */
  watch?: string | boolean;
  stage?: string;
  /** `--from-plan`, with run story only: the stage whose committed plan the run executes (ADR 0016). */
  fromPlan?: string;
  /** `--answer`, repeatable: the input of the gate the run waits at (AC-70). */
  answer?: string[];
  /** `--stats`: counts over every run, read only (stats1). */
  stats?: boolean;
  /** `--json` with `--status` (AC-69) or `--stats` (stats1, AC-7). */
  json?: boolean;
  /** `--cell`, with run task only: the routing cell task-1 uses instead of M·medium (effort1 AC-28, AC-30). */
  cell?: string;
  /** `--by`, with `--resume` and `--answer`: who gave the answers, chat or human (metrics2 D1). */
  by?: string;
  /** `--ground`, with `--resume` and `--answer`: the ground of the answers, policy or human (metrics2 D1). */
  ground?: string;
}

export interface RunIo {
  projectDir?: string;
  out?: (line: string) => void;
  /** The process list and kills; the real ones by default. Tests pass a fake. */
  processes?: ProcessIo;
}

const given = (v: string | boolean | undefined): boolean => v !== undefined && v !== false;
const idOf = (v: string | boolean | undefined): string | undefined => (typeof v === "string" ? v : undefined);

/**
 * metrics2 D1, D8, AC-11: checks `--by` and `--ground` before any action. Gives the answer source, null when neither
 * flag is given, or the refusal message.
 */
function answerSourceOf(options: RunOptions): AnswerSource | null | string {
  const { by, ground } = options;
  if (by === undefined && ground === undefined) return null;
  const goodBy = ANSWER_BY.find((v) => v === by);
  if (by !== undefined && goodBy === undefined) return "--by takes chat or human";
  const goodGround = ANSWER_GROUND.find((v) => v === ground);
  if (ground !== undefined && goodGround === undefined) return "--ground takes policy or human";
  if (!given(options.resume) || (options.answer ?? []).length === 0) return "--by and --ground need --resume with --answer";
  return { ...(goodBy !== undefined ? { by: goodBy } : {}), ...(goodGround !== undefined ? { ground: goodGround } : {}) };
}

async function withSignals(fn: (signal: AbortSignal) => Promise<ExitCode>): Promise<ExitCode> {
  const s = abortOnSignals();
  try {
    return await fn(s.signal);
  } finally {
    s.dispose();
  }
}

export async function runCommand(
  mode: string | undefined,
  description: string | undefined,
  options: RunOptions,
  io: RunIo = {}
): Promise<ExitCode> {
  const projectDir = io.projectDir ?? process.cwd();
  const out = outOf(io);
  const base = { projectDir, out, atEnd: commitMetrics, ...(io.processes ? { processes: io.processes } : {}) };
  const source = answerSourceOf(options);
  if (typeof source === "string") {
    out(source);
    return 1;
  }
  const stats = options.stats === true;
  const actions = [options.resume, options.status, options.cancel, options.watch, stats].filter(given).length;
  if (actions > 1) {
    out("Use one of --resume, --status, --cancel, --watch or --stats.");
    return 1;
  }
  const answers = options.answer ?? [];
  if (stats && (mode !== undefined || options.stage !== undefined || answers.length > 0)) {
    out("--stats takes no run id, mode, --stage or --answer.");
    return 1;
  }
  if (actions === 1 && mode !== undefined) {
    out(`--resume, --status, --cancel and --watch take a run id, not a mode ("${mode}").`);
    return 1;
  }
  if (answers.length > 0 && !given(options.resume)) {
    out("--answer needs --resume: it answers the gate a waiting run stops at.");
    return 1;
  }
  if (options.json === true && !given(options.status) && !stats) {
    out("--json goes with --status or --stats.");
    return 1;
  }
  const cell = options.cell;
  if (cell !== undefined && actions > 0) {
    out(CELL_TASK_ONLY);
    return 1;
  }
  const fromPlan = options.fromPlan;
  if (fromPlan !== undefined && (mode !== "story" || actions > 0)) {
    out("--from-plan applies to run story only.");
    return 1;
  }
  if (fromPlan !== undefined && (description !== undefined || options.stage !== undefined)) {
    out("--from-plan takes no description and no --stage: the plan names both.");
    return 1;
  }
  if (stats) return statsRun({ ...base, json: options.json === true });
  if (given(options.status)) return statusRun({ ...base, id: idOf(options.status), json: options.json === true });
  if (given(options.cancel)) return cancelRun({ ...base, id: idOf(options.cancel) });
  if (given(options.watch)) return withSignals((signal) => watchRun({ ...base, signal, id: idOf(options.watch) }));
  if (given(options.resume)) {
    const stale = staleBuildWarning(projectDir);
    if (stale !== null) out(stale);
    return withSignals((signal) =>
      resumeRun({ ...base, signal, id: idOf(options.resume), ...(answers.length > 0 ? { answers } : {}), ...(source !== null ? { answerSource: source } : {}) })
    );
  }
  if (mode === undefined) {
    out(`Say what to run: ${commandName()} run task "<description>", run plan "<description>" or run story "<description>"; or --resume, --status, --cancel.`);
    return 1;
  }
  // ADR 0015: the old command word only says its new name; it starts no run.
  if (mode === "quick") {
    out(QUICK_RENAMED);
    return 1;
  }
  if (mode !== "task" && mode !== "story" && mode !== "plan") {
    out(`Unknown mode "${mode}": use task, plan or story.`);
    return 1;
  }
  if (options.stage !== undefined && mode === "task") {
    out("--stage applies to run plan and run story only.");
    return 1;
  }
  if (cell !== undefined && mode !== "task") {
    out(CELL_TASK_ONLY);
    return 1;
  }
  if (cell !== undefined && !CELLS.includes(cell)) {
    out(`--cell must be one of ${CELLS.join(", ")}; got ${show(cell)}.`);
    return 1;
  }
  const stale = staleBuildWarning(projectDir);
  if (stale !== null) out(stale);
  return withSignals((signal) =>
    startRun({
      ...base,
      signal,
      mode,
      description: description ?? "",
      ...(options.stage ? { stage: options.stage } : {}),
      ...(cell !== undefined ? { cell } : {}),
      ...(fromPlan !== undefined ? { fromPlan } : {}),
    })
  );
}

/**
 * Q1: a reader that closes the pipe early (`run --status | head`) ends the output; EPIPE on stdout is a normal end,
 * so the process exits quietly with 0. Any other stream error is not ours to hide: it is thrown again.
 */
export function endOnEpipe(stream: NodeJS.WritableStream, exit: (code: number) => void = (c) => process.exit(c)): void {
  stream.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EPIPE") exit(0);
    else throw err;
  });
}

/** Q1: true when the descriptor is a pipe (or a socket); a file or a terminal has no reader that can close early. */
export function isPipe(fd: number, stat: (fd: number) => { isFIFO(): boolean; isSocket(): boolean } = fstatSync): boolean {
  try {
    const s = stat(fd);
    return s.isFIFO() || s.isSocket();
  } catch {
    return false;
  }
}

/** Commander action: runs and exits with the engine's code, after stdout has drained (a pipe is async in Node). */
export async function runAction(mode: string | undefined, description: string | undefined, options: RunOptions): Promise<void> {
  if (isPipe(1)) endOnEpipe(process.stdout);
  const code = await runCommand(mode, description, options);
  // An empty write calls back after every earlier write of this stream is done.
  await new Promise<void>((resolve) => process.stdout.write("", () => resolve()));
  process.exit(code);
}
