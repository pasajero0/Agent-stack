// One try (AC-3 to AC-6, AC-12 to AC-14): prepare the temp copy, run the runner, read the outcome, check, score.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runChild, state } from "./child.mjs";
import { readRunnerOutcome, runnerSpec } from "./runner.mjs";

/** The commits of the runner's temp copy: the switchboard is in `main` even when the project ignores it, and the task runs on `work`. */
const RUNNER_COMMIT = [
  ["commit", "git", ["add", "-A"]],
  ["switchboard", "git", ["add", "-f", ".agents"]],
  ["commit", "git", ["commit", "-q", "--no-verify", "-m", "chore: eval fixture"]],
  ["branch", "git", ["checkout", "-q", "-b", "work"]],
];

/** Makes the temp copy; `failed` names the prepare part that failed, else null; `timedOut` when the try timeout passed. */
export async function prepare(cli, taskDir, fixture, deadline) {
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
    ...RUNNER_COMMIT,
  ];
  for (const [part, cmd, args] of parts) {
    const r = await runChild(cmd, args, dir, { deadline });
    if (r.timedOut) return { dir, failed: null, timedOut: true };
    if (r.code !== 0) return { dir, failed: part, timedOut: false };
  }
  return { dir, failed: null, timedOut: false };
}

/** One line, at most 200 characters. */
function capError(text) {
  const line = String(text).replace(/\s*[\r\n]+\s*/g, " ").trim();
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

/** The runner: `start <workflow> <description>`, once. A human answer needs a terminal, so `answers` are not used. */
async function runnerTry(cli, task, dir, deadline) {
  const spec = runnerSpec(task);
  const ran = await runChild(process.execPath, [cli, "start", spec.workflow, task.description], dir, { kind: "driver", deadline });
  return { timedOut: ran.timedOut, o: readRunnerOutcome(dir, ran), unusedAnswers: 0, check: spec.check, expect: spec.expect };
}

/**
 * One try: prepare, start, read, check, score, clean. `opts` holds `cli`, `timeoutMin` and `keep`.
 * Returns the try record and the kept path.
 */
export async function oneTry(taskDir, task, n, opts) {
  const cli = opts.cli;
  // AC-14: the try timeout runs from the start of prepare to the end of the check.
  const deadline = Date.now() + (opts.timeoutMin ?? 30) * 60_000;
  const prep = await prepare(cli, taskDir, task.fixture, deadline);
  let result;
  if (prep.failed !== null || prep.timedOut) {
    result = {
      n, outcome: "error", check: null, pass: false, runId: null, costUsd: 0, costUnknownCalls: 0,
      durationSec: 0, unusedAnswers: 0, error: prep.timedOut ? "timeout" : `prepare: ${prep.failed} failed`,
    };
  } else {
    const started = Date.now();
    const ran = await runnerTry(cli, task, prep.dir, deadline);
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
