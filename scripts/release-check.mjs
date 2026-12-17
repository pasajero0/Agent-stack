#!/usr/bin/env node
// The release check: one command for the live checks of a release, part story then part evals. Built-ins only.
// It never reads stdin, never builds, commits or pushes. The parts live in scripts/release-check/.
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { setChildLog } from "./eval/child.mjs";
import { appendLog, git, LOCK, newResult, readResult, ROOT, run, say, SHOWN, takeLock } from "./release-check/files.mjs";
import { childLine, lockLine, otherRefusals, parseOptions } from "./release-check/refusals.mjs";
import { storyPart } from "./release-check/story.mjs";

function refuse(lines) {
  for (const line of lines) say(line);
  process.exit(1);
}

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

// (4) Every other refusal, as one list (AC-11 to AC-14).
const refusals = otherRefusals();
if (refusals.length > 0) refuse(refusals);

// (5) The start lines, then the parts. The output of each child goes only to the log (AC-6).
const agentStack = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const commit = git(["rev-parse", "HEAD"]).stdout.trim();
const claude = process.env.AGENT_STACK_CLAUDE ? basename(process.env.AGENT_STACK_CLAUDE) : "claude";
say(`release check ${agentStack} at ${commit.slice(0, 7)} · clean tree · claude: ${claude}`);
say(`result: ${SHOWN.result}`);
say(`log: ${SHOWN.log}`);
setChildLog((line) => appendLog(line.replace(/\0/g, " ")));
run.result = newResult({ agentStack, commit, claude, limitUsd: opts.limitUsd, estimateUsd: { story: 1.64, evals: null } });
await storyPart();
const pass = run.result.story.end === "pass";
say(`release check: ${pass ? "pass" : "fail"}`);
process.exitCode = pass ? 0 : 2;
