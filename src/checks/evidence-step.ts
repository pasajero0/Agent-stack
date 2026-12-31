/** The step `evidence` of an end run: the Show command of the plan, run once in a temp copy at HEAD. */
import { dirname, join, posix } from "node:path";
import { git } from "../adapters/git/git.js";
import { fresh, noted } from "../guards/writes.js";
import type { CommandRecord, Run, StepResult } from "../runner/types.js";
import { loadRunnerConfig, plantedSettings } from "../switchboard/run-config.js";
import { BUILD, EVIDENCE } from "../switchboard/words.js";
import { writeAtomic } from "../utils/write-atomic.js";
import { refusal } from "./commands.js";
import { realRun, type RealRun } from "./evidence-run.js";
import { maskText } from "./evidence-mask.js";
import { realEnv } from "./hidden-result.js";
import { EVIDENCE_FILE, evidenceText, noneText, safeOutput, type EvidenceFacts } from "./evidence-text.js";
import type { CheckRun } from "./run-check.js";
import { showLine } from "./plan-show.js";

/** The first line of a git error. */
const firstLine = (text: string): string => text.trim().split(/\r?\n/)[0] ?? "";

const blocked = (reason: string): StepResult => ({ outcome: "blocked", reason });

/** No real run: the file says why, and the record says `none`, so the story report does not list the step as not run. */
function noRun(run: Run, journal: string, line: string, warnings: string[]): StepResult {
  writeAtomic(join(dirname(journal), EVIDENCE_FILE), noneText(line));
  return { outcome: "ok", commands: [{ name: EVIDENCE, cmd: "none", exit: 0 }], ...noted(fresh(run, warnings)) };
}

/** Why the allow list refuses `commands.build` (when set) or the Show command; null when it refuses none. */
function refusedCommand(dir: string, show: string, build: string | undefined): string | null {
  for (const cmd of [...(build === undefined ? [] : [build]), show]) {
    const why = refusal(dir, cmd);
    if (why !== null) return why;
  }
  return null;
}

export async function evidenceStep(run: Run, _stepName: string): Promise<StepResult> {
  const { story, journal, projectDir: dir } = run.job;
  if (story === undefined || journal === undefined) {
    return blocked(`evidence: the step runs only in the end run of a story; start it with agent-stack story <plan-run-id>`);
  }
  const planPath = posix.join(posix.dirname(story.spec.replace(/\\/g, "/")), "PLAN.md");
  const plan = git(dir, ["show", `HEAD:${planPath}`]);
  if (!plan.ok) return blocked(`evidence: the plan ${planPath} cannot be read at HEAD: ${firstLine(plan.stderr)}`);
  const shown = showLine(plan.stdout);
  if (shown.kind === "bad") return blocked(`evidence: ${shown.problems[0] ?? "the Show line is not valid"}`);
  if (shown.kind === "missing") {
    return noRun(run, journal, "none — the plan names no Show line", [`evidence: no real run: ${planPath} has no Show line`]);
  }
  if (shown.kind === "none") return noRun(run, journal, `none — the plan says: ${shown.reason}`, []);
  const build = loadRunnerConfig(dir).commands[BUILD];
  const refused = refusedCommand(dir, shown.command, build);
  if (refused !== null) return blocked(`evidence: ${refused}`);
  return realStep(run, journal, { command: shown.command, expected: shown.exit, build });
}

/** The real run (`planted.prepare`, build, Show command) and its end as a step result. */
async function realStep(run: Run, journal: string, planned: { command: string; expected: number; build: string | undefined }): Promise<StepResult> {
  const seen = await realRun(run, planned.command, planned.build, plantedSettings(run.job.projectDir).prepare);
  if ("stop" in seen) return seen.stop;
  if (seen.aborted) return { outcome: "aborted", reason: "the evidence run was interrupted" };
  return finish(run, journal, planned, seen);
}

/** Why a command is red: its exit, or the limit it ran over; null when it ended as expected. */
function redLine(run: Run, cmd: string, r: CheckRun, expected: number): string | null {
  if (r.timedOut === true) {
    const key = r.silent === true ? "checkSilentMin" : "checkTimeoutMin";
    return `evidence: \`${cmd}\` ran over run.${key} (${run.config[key]} min)`;
  }
  return r.exit === expected ? null : `evidence: \`${cmd}\` exited ${r.exit}; the plan expects ${expected}`;
}

const endOf = (r: CheckRun): number | "time limit" => (r.timedOut === true ? "time limit" : r.exit);

/** The outcome, the records and the evidence file of a real run that was not interrupted. */
function finish(run: Run, journal: string, planned: { command: string; expected: number; build: string | undefined }, seen: Extract<RealRun, { aborted: false }>): StepResult {
  const { show } = seen;
  const { plan, built, text } = masking(run, planned, seen);
  const reason = reasonOf(run, plan, built, show);
  writeAtomic(join(dirname(journal), EVIDENCE_FILE), evidenceText(factsOf(plan, seen, built, text)));
  const commands = recordsOf(plan.command, built, show);
  if (reason === null) return { outcome: "ok", commands };
  return { outcome: "red", reason: text.output === "" ? reason : `${reason}\n${text.output}`, commands };
}

/** The commands and the output of a real run after the masking; the env is the one of the real run. */
function masking(run: Run, planned: { command: string; expected: number; build: string | undefined }, seen: Extract<RealRun, { aborted: false }>) {
  const env = realEnv(run);
  const safe = safeOutput((seen.show ?? seen.build)?.tail ?? "", planned.command, env);
  const buildMask = planned.build === undefined ? null : maskText([], planned.build, env);
  const plan = { command: safe.command, expected: planned.expected };
  const built = seen.build === null || buildMask === null ? null : { cmd: buildMask.command, run: seen.build };
  return { plan, built, text: { output: safe.output, masked: safe.masked + (buildMask?.count ?? 0) } };
}

type Built = { cmd: string; run: CheckRun } | null;

/** The red reason: the build first, then the Show command; null when both ended as expected. */
function reasonOf(run: Run, plan: { command: string; expected: number }, built: Built, show: CheckRun | null): string | null {
  if (built !== null) {
    const bad = redLine(run, built.cmd, built.run, 0);
    if (bad !== null) return bad;
  }
  return show === null ? null : redLine(run, plan.command, show, plan.expected);
}

/** The facts of the file: all from what the program ran. */
function factsOf(plan: { command: string; expected: number }, seen: Extract<RealRun, { aborted: false }>, built: Built, text: { output: string; masked: number }): EvidenceFacts {
  return {
    command: plan.command,
    expected: plan.expected,
    exit: seen.show === null ? "not started" : endOf(seen.show),
    seconds: seen.seconds,
    commit: seen.head,
    masked: text.masked,
    build: built === null ? null : { command: built.cmd, exit: endOf(built.run) },
    output: text.output,
  };
}

/** The records of the step: the build when it is set, the Show command when it started. */
function recordsOf(command: string, built: Built, show: CheckRun | null): CommandRecord[] {
  return [
    ...(built === null ? [] : [{ name: BUILD, cmd: built.cmd, exit: built.run.exit }]),
    ...(show === null ? [] : [{ name: EVIDENCE, cmd: command, exit: show.exit }]),
  ];
}
