// The children of the release check: a paid child with its process group in the result file (AC-6), the limit and the
// timeout of part story (AC-16, AC-18), and the halt after a stop. Built-ins only.
import { join } from "node:path";
import { runChild, state, stopCurrent } from "../eval/child.mjs";
import { crashText, plural } from "../eval/common.mjs";
import { costOf, readJournal, runFolders } from "../eval/runner.mjs";
import { halt, ROOT, run, saveResult } from "./files.mjs";

/** The program that part story calls: `bin/cli.mjs` of the repository. */
export const CLI = join(ROOT, "bin", "cli.mjs");

/** Seconds from a test seam (a human never sets it), else the default. */
function seconds(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** The limits: 30 minutes for part story, 30 s between SIGTERM and SIGKILL, a reading of the cost every 5 s. */
export const LIMITS = {
  timeoutSec: seconds("AGENT_STACK_RELCHECK_TIMEOUT_SEC", 1800),
  graceSec: seconds("AGENT_STACK_RELCHECK_GRACE_SEC", 30),
  pollSec: seconds("AGENT_STACK_RELCHECK_POLL_SEC", 5),
};

export const timeoutText = () =>
  LIMITS.timeoutSec % 60 === 0
    ? `timeout after ${plural(LIMITS.timeoutSec / 60, "minute", "minutes")}`
    : `timeout after ${plural(LIMITS.timeoutSec, "second", "seconds")}`;

/** A limit or a timeout ends part story: `ran` when the command of a check was stopped, not left out. */
export class PartStop extends Error {
  constructor(reason, ran) {
    super(reason);
    this.reason = reason;
    this.ran = ran;
  }
}

/** After a stop of the call (`halt.why`) the part code waits here for ever, so the stop handler alone writes. */
export async function haltHere() {
  if (halt.why !== null) await new Promise(() => {});
}

/** Waits for a child; after a stop of the call it never goes on. */
export async function settle(pending) {
  const value = await pending;
  await haltHere();
  return value;
}

/**
 * The known cost of the temp project: the sum of `cost` of the role steps of all its journals, and the steps with
 * none. A half-written last line of a journal is left out (AC-16); a journal that cannot be read counts as unknown.
 */
export function knownCost(project) {
  let usd = 0;
  let unknown = 0;
  if (project === null) return { usd, unknown };
  for (const id of runFolders(project)) {
    const journal = readJournal(project, id, true);
    if (journal.lines === undefined) {
      if (journal.error !== "no journal") unknown++;
      continue;
    }
    const cost = costOf(journal.lines.filter((l) => l.type === "step"));
    usd += cost.costUsd;
    unknown += cost.costUnknownCalls;
  }
  return { usd, unknown };
}

export const money = ({ usd, unknown }) => `${unknown > 0 ? "at least " : ""}$${usd.toFixed(2)}`;
export const limitText = (limitUsd, cost) => `limit $${limitUsd.toFixed(2)} reached: ${money(cost)} spent`;

/** Whether a paid command started in this call: a failed write before it refuses, after it stops (AC-19). */
export const paid = { started: false };

/**
 * Runs `program args` in `cwd` as a paid child; `command` is the text that the result file shows. The child is
 * detached, so its pid is its process group. With `limit` ({ usd, project }) the known cost is read every POLL
 * seconds, and the child is stopped at the first reading at or above the limit (AC-16).
 */
export async function runPaid(program, args, command, cwd, { deadline = null, limit = null } = {}) {
  // A failed write just before this call has set a stop: no paid child starts after it.
  await haltHere();
  paid.started = true;
  const pending = runChild(program, args, cwd, { kind: "driver", deadline, graceMs: LIMITS.graceSec * 1000 });
  const pid = state.current?.child.pid ?? null;
  if (pid !== null) {
    run.result.child = { group: pid, command };
    saveResult();
  }
  let hit = null;
  const timer =
    limit === null || pid === null
      ? null
      : setInterval(() => {
          if (hit !== null || halt.why !== null) return;
          const cost = knownCost(limit.project);
          if (cost.usd >= limit.usd) {
            hit = cost;
            // `pending` ends only when the whole group is gone, so `child` is never null while a member lives.
            void stopCurrent();
          }
        }, LIMITS.pollSec * 1000);
  const r = await settle(pending);
  if (timer !== null) clearInterval(timer);
  if (pid !== null) {
    run.result.child = null;
    saveResult();
  }
  if (hit !== null) throw new PartStop(limitText(limit.usd, hit), true);
  return r;
}

/** The line that a program said about a stop of its own (`stop:`, `refused:` or `error:`), else null. */
function stopLine(r) {
  const all = `${r.stdout}\n${r.stderr}`.split("\n").map((l) => l.trim());
  return all.find((l) => /^(stop|refused|error):/.test(l)) ?? null;
}

/** The detail of a command that did not exit 0: its `stop:`, `refused:` or `error:` line, else the crash text (AC-15). */
export const failText = (r) => stopLine(r) ?? crashText(r);
