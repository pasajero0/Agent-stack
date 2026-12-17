#!/usr/bin/env node
// The release check: one command for the live checks of a release, part story then part evals. Built-ins only.
// It never reads stdin, never builds, commits or pushes. The parts live in scripts/release-check/.
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { setChildLog } from "./eval/child.mjs";
import { evalsPart } from "./release-check/evals.mjs";
import {
  appendLog, emptyLog, git, LOCK, newResult, notStarted, readResult, removeResult, ROOT, run, saveResult, say, SHOWN, takeLock,
} from "./release-check/files.mjs";
import { childLine, evalTasks, lockLine, otherRefusals, parseOptions } from "./release-check/refusals.mjs";
import { bothPassed, estimate, partsToRun } from "./release-check/repeat.mjs";
import { installStops, stopFor } from "./release-check/stops.mjs";
import { storyPart } from "./release-check/story.mjs";

function refuse(lines) {
  for (const line of lines) say(line);
  process.exit(1);
}

// (0) Signals, uncaught errors and failed writes stop the call in one way (AC-19, AC-20).
installStops();

// (1) The options: a bad one is refused first and alone (AC-14).
const opts = parseOptions(process.argv.slice(2));
if (opts.problem !== null) refuse([opts.problem]);

// (2) The lock (AC-22).
let held;
try {
  held = takeLock();
} catch (e) {
  refuse([`refused: cannot write ${LOCK}: ${e?.code ?? e?.message ?? e}`]);
}
if (held !== null) refuse([lockLine(held)]);

// (3) A paid child of an earlier call (AC-23).
const read = readResult();
const child = childLine(read);
if (child !== null) refuse([child]);

// (4) Both parts passed on this commit: nothing to run, and no other refusal (AC-7).
const commit = git(["rev-parse", "HEAD"]).stdout.trim();
const short = commit.slice(0, 7);
if (bothPassed(read, commit, opts.again)) {
  for (const part of ["story", "evals"]) say(`${part}: pass on ${short}, not run again`);
  say("release check: pass");
  process.exit(0);
}

// (5) Every other refusal, as one list (AC-11 to AC-14).
const refusals = otherRefusals();
if (refusals.length > 0) refuse(refusals);

// (6) The start lines, the line of a new start or of a part not run again, the estimate (AC-7 to AC-10).
const parts = partsToRun(read, commit, opts.again);
if (parts.start !== null) {
  removeResult();
  emptyLog();
}
const agentStack = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const claude = process.env.AGENT_STACK_CLAUDE ? basename(process.env.AGENT_STACK_CLAUDE) : "claude";
say(`release check ${agentStack} at ${short} · clean tree · claude: ${claude}`);
say(`result: ${SHOWN.result}`);
say(`log: ${SHOWN.log}`);
if (parts.start !== null) say(parts.start);
for (const part of ["story", "evals"]) if (!parts[part]) say(`${part}: pass on ${short}, not run again`);
const { lines, estimateUsd } = estimate(parts, opts.limitUsd, evalTasks().picked.length);
for (const line of lines) say(line);
const fresh = newResult({ agentStack, commit, claude, limitUsd: opts.limitUsd, estimateUsd });
// A repeat keeps `startedAt` and the parts that it does not run.
run.result =
  parts.old === null
    ? fresh
    : {
        ...fresh,
        startedAt: parts.old.startedAt ?? fresh.startedAt,
        story: parts.story ? notStarted.story() : parts.old.story,
        evals: parts.evals ? notStarted.evals() : parts.old.evals,
      };
saveResult();

// (7) The parts; the output of each child goes only to the log (AC-6).
setChildLog((line) => appendLog(line.replace(/\0/g, " ")));
try {
  if (parts.story) await storyPart(opts.limitUsd);
  if (parts.evals && run.result.story.end === "pass") await evalsPart();
} catch (e) {
  await stopFor(`error: ${e instanceof Error ? e.message : String(e)}`);
}
const pass = run.result.story.end === "pass" && run.result.evals.end === "pass";
say(`release check: ${pass ? "pass" : "fail"}`);
process.exitCode = pass ? 0 : 2;
