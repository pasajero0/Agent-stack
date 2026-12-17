// The stops of the release check: a signal, an uncaught error and a failed write stop the paid child, and the handler
// alone writes the end (AC-19, AC-20). Built-ins only.
import { handleSignals, state, stopCurrent } from "../eval/child.mjs";
import { round2 } from "../eval/common.mjs";
import { moveNewResults } from "./evals.mjs";
import { halt, onWriteFail, run, saveResult, say, toTerminal } from "./files.mjs";
import { knownCost, paid } from "./paid.mjs";

const SIGNALS = ["SIGHUP", "SIGINT", "SIGTERM"];
const message = (e) => (e instanceof Error ? e.message : String(e));

/** The part that runs now, or null. */
function runningPart() {
  if (run.result === null) return null;
  return ["story", "evals"].find((name) => run.result[name]?.end === "running") ?? null;
}

/** Ends the part that runs with `end` and `reason`, keeps its temp project, writes the result file, prints its line. */
function endPart(name, end, reason) {
  const part = run.result[name];
  part.end = end;
  part.reason = reason;
  if (run.partStarted !== null) part.seconds = Math.round((Date.now() - run.partStarted) / 1000);
  if (name === "story") {
    part.project = part.project ?? state.currentDir;
    const cost = knownCost(part.project);
    part.costUsd = round2(cost.usd);
    part.unknownCostSteps = cost.unknown;
  } else {
    const moved = moveNewResults();
    if (moved !== null) {
      part.results = moved;
      part.reason = `${reason} · results moved to ${moved}`;
    }
  }
  run.result.child = null;
  saveResult();
  const kept = name === "story" && part.project !== null ? ` · kept ${part.project}` : "";
  say(`${name}: ${end} · ${part.reason}${kept}`);
}

/**
 * Stops the child of the moment, and each child that the part code started while it waited, until none is left. The
 * handler may run inside the code that wrote, so that code first runs on to its next wait (`haltHere`, `settle`).
 */
async function stopAll() {
  for (let round = 0; round < 2; round++) {
    let last = null;
    while (state.current !== null && state.current !== last) {
      last = state.current;
      await stopCurrent();
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/**
 * An uncaught error or a failed write: stop every child, end the running part `fail`, and exit 2. Before the first
 * paid command a failed write is the refusal of AC-19 instead: `refused: <line>` and exit 1.
 */
export async function stopFor(reason, refusal = false) {
  if (halt.why !== null) return;
  halt.why = reason;
  halt.byError = true;
  await stopAll();
  const name = runningPart();
  if (name !== null) endPart(name, "fail", reason);
  if (refusal) {
    toTerminal(`refused: ${reason}`);
    process.exit(1);
  }
  if (name === null) say(reason);
  say("release check: fail");
  process.exit(2);
}

/** Puts the handlers in place, once, before anything else of the call. */
export function installStops() {
  // The stop is set when the signal comes, before the child is stopped, so no other handler takes over (one writer).
  for (const signal of SIGNALS) {
    process.on(signal, () => {
      halt.why ??= signal;
    });
  }
  handleSignals(true, (signal, code) => {
    // An error stop that came first writes the end itself.
    if (halt.byError) return;
    const name = runningPart();
    if (name !== null) {
      endPart(name, "stopped", signal);
      say("release check: stopped");
    }
    process.exit(code);
  });
  process.on("uncaughtException", (e) => void stopFor(`error: ${message(e)}`));
  process.on("unhandledRejection", (e) => void stopFor(`error: ${message(e)}`));
  onWriteFail((line) => void stopFor(line, !paid.started));
}
