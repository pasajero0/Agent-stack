// One try (AC-3 to AC-6, AC-12 to AC-14): prepare the temp copy, run the driver (or, with --runner, the runner),
// read the outcome, check, score.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runChild, state } from "./child.mjs";
import { crashText } from "./common.mjs";
import { readRunnerOutcome, runnerSpec } from "./runner.mjs";

/** The commits of the runner's temp copy: the switchboard is in `main` even when the project ignores it, and the task runs on `work`. */
const RUNNER_COMMIT = [
  ["commit", "git", ["add", "-A"]],
  ["switchboard", "git", ["add", "-f", ".agents"]],
  ["commit", "git", ["commit", "-q", "--no-verify", "-m", "chore: eval fixture"]],
  ["branch", "git", ["checkout", "-q", "-b", "work"]],
];
const DRIVER_COMMIT = [
  ["commit", "git", ["add", "-A"]],
  ["commit", "git", ["commit", "-q", "--no-verify", "-m", "chore: eval fixture"]],
];

/** Makes the temp copy; `failed` names the prepare part that failed, else null; `timedOut` when the try timeout passed. */
export async function prepare(cli, taskDir, fixture, deadline, runner) {
  let dir = null;
  try {
    dir = mkdtempSync(join(tmpdir(), "agent-stack-eval-"));
    state.currentDir = dir;
    cpSync(join(taskDir, fixture), dir, { recursive: true });
  } catch {
    return { dir, failed: "copy", timedOut: false };
  }
  const parts = [
    ["git", "git", ["init", "-q", "-b", "main"]],
    ["git", "git", ["config", "--local", "user.name", "agent-stack eval"]],
    ["git", "git", ["config", "--local", "user.email", "eval@agent-stack.invalid"]],
    ["git", "git", ["config", "--local", "commit.gpgsign", "false"]],
    ["generate", process.execPath, [cli, "generate"]],
    ...(runner ? RUNNER_COMMIT : DRIVER_COMMIT),
  ];
  for (const [part, cmd, args] of parts) {
    const r = await runChild(cmd, args, dir, { deadline });
    if (r.timedOut) return { dir, failed: null, timedOut: true };
    if (r.code !== 0) return { dir, failed: part, timedOut: false };
  }
  return { dir, failed: null, timedOut: false };
}

/** The outcome by the Contract's Outcome table, with the run id and the cost from the run file. */
function readOutcome(dir, r) {
  const runs = join(dir, ".claude", "tmp", "runs");
  let folders = [];
  try {
    folders = readdirSync(runs, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    folders = [];
  }
  let run = null;
  if (folders.length === 1) {
    try {
      const v = JSON.parse(readFileSync(join(runs, folders[0], "run.json"), "utf8"));
      if (v !== null && typeof v === "object" && !Array.isArray(v)) run = v;
    } catch {
      run = null;
    }
  }
  const base = {
    runId: folders.length === 1 ? folders[0] : null,
    costUsd: typeof run?.costUsd === "number" && Number.isFinite(run.costUsd) && run.costUsd >= 0 ? run.costUsd : 0,
    costUnknownCalls: Number.isInteger(run?.costUnknownCalls) && run.costUnknownCalls > 0 ? run.costUnknownCalls : 0,
    error: null,
  };
  const error = (text) => ({ ...base, outcome: "error", error: text });
  if (r.code !== 0 && r.code !== 3) return error(crashText(r));
  if (folders.length > 1) return error("more than one run folder");
  if (run === null) return error("no run file");
  if (r.code === 0 && (run.status === "finished" || run.status === "cancelled")) return { ...base, outcome: run.status };
  // The card names this gate, `next` does not. It is an error, so no answer of the eval task is sent to it.
  if (r.code === 3 && run.status === "waiting" && run.card?.gate === "cleanup-off") {
    return error(`gate:cleanup-off: the driver cannot read the process list (${run.cleanupOff ?? "no reason given"})`);
  }
  if (r.code === 3 && run.status === "waiting" && typeof run.next === "string") {
    if (run.next === "gate:limit") return { ...base, outcome: `gate:limit ${run.limitReason ?? "unknown"}` };
    if (run.next.startsWith("gate:")) return { ...base, outcome: run.next };
  }
  return error("unexpected driver state");
}

/** One line, at most 200 characters. */
function capError(text) {
  const line = String(text).replace(/\s*[\r\n]+\s*/g, " ").trim();
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

/** The driver: `run task`, then one `--resume` with an answer for each gate (AC-5); a refused `--resume` ends the loop (AC-12). */
async function driverTry(cli, task, dir, deadline) {
  const answers = task.answers ?? [];
  const driverRun = (args) => runChild(process.execPath, [cli, "run", ...args], dir, { kind: "driver", deadline });
  let driver = await driverRun(task.cell === undefined ? ["task", task.description] : ["task", "--cell", task.cell, task.description]);
  let o = readOutcome(dir, driver);
  let next = 0;
  while (!driver.timedOut && driver.code === 3 && o.outcome.startsWith("gate:") && o.runId !== null && next < answers.length) {
    driver = await driverRun(["--resume", o.runId, "--answer", answers[next++]]);
    o = readOutcome(dir, driver);
  }
  return { timedOut: driver.timedOut, o, unusedAnswers: answers.length - next, check: task.check, expect: task.expect };
}

/** The runner: `start <workflow> <description>`, once. A human answer needs a terminal, so `answers` are not used. */
async function runnerTry(cli, task, dir, deadline) {
  const spec = runnerSpec(task);
  const ran = await runChild(process.execPath, [cli, "start", spec.workflow, task.description], dir, { kind: "driver", deadline });
  return { timedOut: ran.timedOut, o: readRunnerOutcome(dir, ran), unusedAnswers: 0, check: spec.check, expect: spec.expect };
}

/**
 * One try: prepare, start, read, check, score, clean. `opts` holds `cli`, `timeoutMin`, `keep` and `runner`.
 * Returns the try record and the kept path.
 */
export async function oneTry(taskDir, task, n, opts) {
  const cli = opts.cli;
  // AC-14: the try timeout runs from the start of prepare to the end of the check.
  const deadline = Date.now() + (opts.timeoutMin ?? 30) * 60_000;
  const prep = await prepare(cli, taskDir, task.fixture, deadline, opts.runner === true);
  let result;
  if (prep.failed !== null || prep.timedOut) {
    result = {
      n, outcome: "error", check: null, pass: false, runId: null, costUsd: 0, costUnknownCalls: 0,
      durationSec: 0, unusedAnswers: 0, error: prep.timedOut ? "timeout" : `prepare: ${prep.failed} failed`,
    };
  } else {
    const started = Date.now();
    const ran = await (opts.runner === true ? runnerTry : driverTry)(cli, task, prep.dir, deadline);
    const { o } = ran;
    const checked = ran.timedOut ? null : await runChild("/bin/sh", ["-c", ran.check], prep.dir, { deadline });
    const timedOut = checked === null || checked.timedOut;
    const check = timedOut ? null : checked.code;
    result = {
      n, outcome: timedOut ? "error" : o.outcome, check, pass: !timedOut && o.outcome === ran.expect && check === 0,
      runId: o.runId, costUsd: o.costUsd, costUnknownCalls: o.costUnknownCalls,
      durationSec: Math.round((Date.now() - started) / 1000), unusedAnswers: ran.unusedAnswers,
      error: timedOut ? "timeout" : o.error === null ? null : capError(o.error),
    };
  }
  let kept = null;
  if (prep.dir !== null) {
    if (opts.keep) kept = prep.dir;
    else rmSync(prep.dir, { recursive: true, force: true });
  }
  state.currentDir = null;
  return { result, kept };
}
