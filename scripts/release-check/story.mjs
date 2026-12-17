// Part story of the release check: the temp project, checks 1 to 5, the limit, the timeout and the end of the part
// (AC-2 to AC-4, AC-15, AC-16, AC-18).
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runChild } from "../eval/child.mjs";
import { clock, round2 } from "../eval/common.mjs";
import { runFolders } from "../eval/runner.mjs";
import { prepare } from "../eval/try.mjs";
import { notStarted, ROOT, run, saveResult, say } from "./files.mjs";
import { CLI, failText, haltHere, knownCost, LIMITS, limitText, money, PartStop, runPaid, settle, timeoutText } from "./paid.mjs";
import { laterChecks } from "./story-checks.mjs";

/** The checks of part story, in their order (the Contract of the spec). */
const CHECKS = [
  "spec run", "spec accepted", "plan run", "plan accepted", "story done",
  "tasks left out the end commands", "end run ran the end commands", "second call starts no run",
  "each criterion has a test", "all tests green", "package.json unchanged", "nothing uncommitted",
];

const outputLines = (r) => `${r.stdout}\n${r.stderr}`.split("\n").map((l) => l.trim());

/** Records one check in the result and prints its line. */
function record(part, name, result, detail) {
  part.checks.push({ name, result, detail });
  say(`story: ${name}: ${result} · ${detail}`);
  return result === "ok";
}

/**
 * The children of part story in its temp project: each starts only while the known cost is below the limit (AC-16),
 * and each has the deadline of the part (AC-18). `paid` runs `agent-stack <args>`; `other` runs a free command.
 */
function children(project, deadline, limitUsd) {
  const belowLimit = () => {
    const cost = knownCost(project);
    if (cost.usd >= limitUsd) throw new PartStop(limitText(limitUsd, cost), false);
  };
  const inTime = (r) => {
    if (r.timedOut) throw new PartStop(timeoutText(), true);
    return r;
  };
  return {
    project,
    async paid(args) {
      belowLimit();
      const opts = { deadline, limit: { usd: limitUsd, project } };
      return inTime(await runPaid(process.execPath, [CLI, ...args], `agent-stack ${args.join(" ")}`, project, opts));
    },
    async other(cmd, args) {
      await haltHere();
      belowLimit();
      return inTime(await settle(runChild(cmd, args, project, { deadline })));
    },
  };
}

/** Checks 1 and 3: a start adds exactly one run folder, exits 0 and prints no line NO GUARANTEES. Its run id, or null. */
async function startCheck(part, kids, name, args) {
  const before = new Set(runFolders(kids.project));
  const r = await kids.paid(args);
  const added = runFolders(kids.project).filter((f) => !before.has(f));
  let red = null;
  if (r.code !== 0) red = failText(r);
  else if (added.length !== 1) red = `${added.length} run folders added, not 1`;
  else if (outputLines(r).includes("NO GUARANTEES")) red = "NO GUARANTEES";
  record(part, name, red === null ? "ok" : "red", red ?? added[0]);
  return red === null ? added[0] : null;
}

/** Checks 2 and 4: `accept <id> --yes`, only here, only in the temp project of this call (AC-3). */
async function acceptCheck(part, kids, name, id) {
  const r = await kids.other(process.execPath, [CLI, "accept", id, "--yes"]);
  return record(part, name, r.code === 0 ? "ok" : "red", r.code === 0 ? id : failText(r));
}

/** Check 5: the story ends `story done`, with no line `no guarantees:`. */
async function storyCheck(part, kids, planId) {
  const name = "story done";
  const r = await kids.paid(["story", planId]);
  const lines = outputLines(r);
  if (r.code !== 0) return record(part, name, "red", failText(r));
  const unguarded = lines.find((l) => l.startsWith("no guarantees:"));
  if (unguarded !== undefined) return record(part, name, "red", unguarded);
  if (!lines.includes("story done")) return record(part, name, "red", "no line story done");
  return record(part, name, "ok", "story done");
}

/** Checks 1 to 5 in the temp project; true when all five are ok. */
async function firstChecks(part, kids, sample) {
  const specId = await startCheck(part, kids, "spec run", ["start", "spec", sample.spec]);
  if (specId === null) return false;
  part.runs.spec = specId;
  if (!(await acceptCheck(part, kids, "spec accepted", specId))) return false;
  const planId = await startCheck(part, kids, "plan run", ["start", "plan", sample.plan, "--after", specId]);
  if (planId === null) return false;
  part.runs.plan = planId;
  if (!(await acceptCheck(part, kids, "plan accepted", planId))) return false;
  return storyCheck(part, kids, planId);
}

/**
 * The end of part story: the cost, the time, the line. The result file is written first; then a passed part removes
 * its temp project (a removal that fails keeps the path and gives a warning), and a failed one keeps it.
 */
function endStory(part, started, reason) {
  const cost = knownCost(part.project);
  part.costUsd = round2(cost.usd);
  part.unknownCostSteps = cost.unknown;
  part.seconds = Math.round((Date.now() - started) / 1000);
  part.end = reason === null ? "pass" : "fail";
  part.reason = reason;
  saveResult();
  if (reason !== null) {
    say(`story: fail · ${reason}${part.project === null ? "" : ` · kept ${part.project}`}`);
    return;
  }
  let notRemoved = null;
  try {
    rmSync(part.project, { recursive: true, force: true });
    part.project = null;
    saveResult();
  } catch (e) {
    notRemoved = e?.code ?? (e instanceof Error ? e.message : String(e));
  }
  say(`story: pass · ${money(cost)} · ${clock(part.seconds)}`);
  if (notRemoved !== null) say(`warning: cannot remove the temp project ${part.project} (${notRemoved})`);
}

/** Part story (AC-2): prepare the temp project, run checks 1 to 12, end the part. */
export async function storyPart(limitUsd) {
  const part = { ...notStarted.story(), end: "running" };
  run.result.story = part;
  const started = Date.now();
  run.partStarted = started;
  const deadline = started + LIMITS.timeoutSec * 1000;
  saveResult();
  let stop = null;
  try {
    const prep = await settle(prepare(CLI, join(ROOT, "evals", "story"), "fixture", deadline, true));
    part.project = prep.dir;
    if (prep.timedOut) throw new PartStop(timeoutText(), false);
    if (prep.failed !== null) throw new PartStop(`prepare: ${prep.failed} failed`, false);
    const sample = JSON.parse(readFileSync(join(ROOT, "evals", "story", "sample.json"), "utf8"));
    const kids = children(prep.dir, deadline, limitUsd);
    if (await firstChecks(part, kids, sample)) await laterChecks(part, kids, part.runs.plan, record);
  } catch (e) {
    if (!(e instanceof PartStop)) throw e;
    if (e.ran) record(part, CHECKS[part.checks.length], "red", e.reason);
    stop = e.reason;
  }
  const firstRed = part.checks.find((c) => c.result === "red");
  const why = stop ?? `after the red check ${firstRed?.name}`;
  for (const name of CHECKS.slice(part.checks.length)) record(part, name, "not run", why);
  // The part passes only with its 12 checks, each ok.
  const allOk = part.checks.length === CHECKS.length && part.checks.every((c) => c.result === "ok");
  let reason = stop;
  if (reason === null && firstRed !== undefined) reason = `${firstRed.name}: ${firstRed.detail}`;
  if (reason === null && !allOk) reason = "not all 12 checks are ok";
  return endStory(part, started, reason);
}
