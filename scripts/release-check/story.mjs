// Part story of the release check: the temp project, checks 1 to 5, the cost and the end of the part (AC-2 to AC-4, AC-15).
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runChild } from "../eval/child.mjs";
import { clock, round2 } from "../eval/common.mjs";
import { costOf, readJournal, runFolders } from "../eval/runner.mjs";
import { prepare } from "../eval/try.mjs";
import { notStarted, ROOT, run, saveResult, say } from "./files.mjs";
import { CLI, failText, runPaid } from "./paid.mjs";
import { laterChecks } from "./story-checks.mjs";

/** The checks of part story, in their order (the Contract of the spec). */
const CHECKS = [
  "spec run", "spec accepted", "plan run", "plan accepted", "story done",
  "tasks left out the end commands", "end run ran the end commands", "second call starts no run",
  "each criterion has a test", "all tests green", "package.json unchanged", "nothing uncommitted",
];

const outputLines = (r) => `${r.stdout}\n${r.stderr}`.split("\n").map((l) => l.trim());

/** The known cost of the temp project: the sum of `cost` of the role steps of all its journals, and the steps with none. */
function knownCost(project) {
  let usd = 0;
  let unknown = 0;
  if (project === null) return { usd, unknown };
  for (const id of runFolders(project)) {
    const journal = readJournal(project, id);
    if (journal.lines === undefined) {
      // A journal that cannot be read may hold steps: their cost is unknown.
      if (journal.error !== "no journal") unknown++;
      continue;
    }
    const cost = costOf(journal.lines.filter((l) => l.type === "step"));
    usd += cost.costUsd;
    unknown += cost.costUnknownCalls;
  }
  return { usd, unknown };
}

const money = ({ usd, unknown }) => `${unknown > 0 ? "at least " : ""}$${usd.toFixed(2)}`;

/** Records one check in the result and prints its line. */
function record(part, name, result, detail) {
  part.checks.push({ name, result, detail });
  say(`story: ${name}: ${result} · ${detail}`);
  return result === "ok";
}

/** Checks 1 and 3: a start adds exactly one run folder, exits 0 and prints no line NO GUARANTEES. Its run id, or null. */
async function startCheck(part, project, name, args) {
  const before = new Set(runFolders(project));
  const r = await runPaid(process.execPath, [CLI, ...args], `agent-stack ${args.join(" ")}`, project);
  const added = runFolders(project).filter((f) => !before.has(f));
  let red = null;
  if (r.code !== 0) red = failText(r);
  else if (added.length !== 1) red = `${added.length} run folders added, not 1`;
  else if (outputLines(r).includes("NO GUARANTEES")) red = "NO GUARANTEES";
  record(part, name, red === null ? "ok" : "red", red ?? added[0]);
  return red === null ? added[0] : null;
}

/** Checks 2 and 4: `accept <id> --yes`, only here, only in the temp project of this call (AC-3). */
async function acceptCheck(part, project, name, id) {
  const r = await runChild(process.execPath, [CLI, "accept", id, "--yes"], project);
  return record(part, name, r.code === 0 ? "ok" : "red", r.code === 0 ? id : failText(r));
}

/** Check 5: the story ends `story done`, with no line `no guarantees:`. */
async function storyCheck(part, project, planId) {
  const name = "story done";
  const r = await runPaid(process.execPath, [CLI, "story", planId], `agent-stack story ${planId}`, project);
  const lines = outputLines(r);
  if (r.code !== 0) return record(part, name, "red", failText(r));
  const unguarded = lines.find((l) => l.startsWith("no guarantees:"));
  if (unguarded !== undefined) return record(part, name, "red", unguarded);
  if (!lines.includes("story done")) return record(part, name, "red", "no line story done");
  return record(part, name, "ok", "story done");
}

/** Checks 1 to 5 in the temp project; true when all five are ok. */
async function firstChecks(part, project, sample) {
  const specId = await startCheck(part, project, "spec run", ["start", "spec", sample.spec]);
  if (specId === null) return false;
  part.runs.spec = specId;
  if (!(await acceptCheck(part, project, "spec accepted", specId))) return false;
  const planId = await startCheck(part, project, "plan run", ["start", "plan", sample.plan, "--after", specId]);
  if (planId === null) return false;
  part.runs.plan = planId;
  if (!(await acceptCheck(part, project, "plan accepted", planId))) return false;
  return storyCheck(part, project, planId);
}

/** The end of part story: the cost, the time, the line; a passed part removes its temp project, a failed one keeps it. */
function endStory(part, started, reason) {
  const cost = knownCost(part.project);
  part.costUsd = round2(cost.usd);
  part.unknownCostSteps = cost.unknown;
  part.seconds = Math.round((Date.now() - started) / 1000);
  if (reason === null) {
    part.end = "pass";
    rmSync(part.project, { recursive: true, force: true });
    part.project = null;
    say(`story: pass · ${money(cost)} · ${clock(part.seconds)}`);
  } else {
    part.end = "fail";
    part.reason = reason;
    say(`story: fail · ${reason}${part.project === null ? "" : ` · kept ${part.project}`}`);
  }
  saveResult();
}

/** Part story (AC-2): prepare the temp project, run checks 1 to 12, end the part. */
export async function storyPart() {
  const part = { ...notStarted.story(), end: "running" };
  run.result.story = part;
  const started = Date.now();
  saveResult();
  const prep = await prepare(CLI, join(ROOT, "evals", "story"), "fixture", null, true);
  part.project = prep.dir;
  if (prep.failed !== null) return endStory(part, started, `prepare: ${prep.failed} failed`);
  const sample = JSON.parse(readFileSync(join(ROOT, "evals", "story", "sample.json"), "utf8"));
  if (await firstChecks(part, prep.dir, sample)) await laterChecks(part, prep.dir, part.runs.plan, record);
  const firstRed = part.checks.find((c) => c.result === "red");
  for (const name of CHECKS.slice(part.checks.length)) record(part, name, "not run", `after the red check ${firstRed?.name}`);
  return endStory(part, started, firstRed === undefined ? null : `${firstRed.name}: ${firstRed.detail}`);
}
