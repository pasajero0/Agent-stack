// Checks 6 to 12 of part story: they read what the story left in the temp project (AC-4). Built-ins only.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readJournal, runFolders } from "../eval/runner.mjs";
import { ROOT } from "./files.mjs";
import { failText } from "./paid.mjs";
import { statusPaths } from "./refusals.mjs";

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};
const readBytes = (path) => {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
};

/** The names of the commands in the step lines of the journal of run `id`; null when the journal cannot be read. */
function commandsOf(project, id) {
  const journal = readJournal(project, id);
  if (journal.lines === undefined) return null;
  return journal.lines
    .filter((l) => l.type === "step" && Array.isArray(l.commands))
    .flatMap((l) => l.commands.filter((c) => c !== null && typeof c === "object"));
}

/** Check 6: `atEnd` is not empty, and no run of kind task ran a command of it. */
function tasksLeftOutEnd(atEnd, runs, project) {
  if (!Array.isArray(atEnd) || atEnd.length === 0) return ["red", "atEnd of .agents/switchboard/story.json is empty"];
  if (runs === null) return ["red", "the story state cannot be read"];
  const tasks = runs.filter((r) => r.kind === "task");
  if (tasks.length === 0) return ["red", "the story state has no run of kind task"];
  for (const t of tasks) {
    const commands = commandsOf(project, t.id);
    if (commands === null) return ["red", `the journal of ${t.id} cannot be read`];
    const ran = commands.find((c) => atEnd.includes(c.name));
    if (ran !== undefined) return ["red", `${t.id} ran ${ran.name}`];
  }
  return ["ok", `${tasks.length} task runs, none ran ${atEnd.join(", ")}`];
}

/** Check 7: the last run of kind end ran each command of `atEnd` with exit 0. */
function endRanEnd(atEnd, runs, project) {
  if (runs === null) return ["red", "the story state cannot be read"];
  const end = runs.findLast((r) => r.kind === "end");
  if (end === undefined) return ["red", "the story state has no run of kind end"];
  const commands = commandsOf(project, end.id);
  if (commands === null) return ["red", `the journal of ${end.id} cannot be read`];
  const names = Array.isArray(atEnd) ? atEnd : [];
  const missing = names.find((n) => !commands.some((c) => c.name === n && c.exit === 0));
  if (missing !== undefined) return ["red", `${end.id} has no step with ${missing} and exit 0`];
  return ["ok", `${end.id}: ${names.join(", ")} exit 0`];
}

/** Check 8: a second `story` exits 0 and changes no run folder and no byte of the story state. */
async function secondCall(kids, planId, statePath) {
  const project = kids.project;
  const folders = runFolders(project).sort().join(" ");
  const state = readBytes(statePath);
  const r = await kids.paid(["story", planId]);
  if (r.code !== 0) return ["red", failText(r)];
  const added = runFolders(project).filter((f) => !folders.split(" ").includes(f));
  if (added.length > 0) return ["red", `a run folder was added: ${added.join(", ")}`];
  if (runFolders(project).sort().join(" ") !== folders) return ["red", "the run folders changed"];
  const now = readBytes(statePath);
  if (state === null || now === null || !state.equals(now)) return ["red", "the story state changed"];
  return ["ok", "no new run"];
}

/** Check 9: one spec, and `.claude/bin/trace <stage>` says every criterion has a test. */
async function traced(kids, part) {
  const project = kids.project;
  const specs = join(project, "docs", "specs");
  let stages = [];
  try {
    stages = readdirSync(specs, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(specs, d.name, "SPEC.md")));
  } catch {
    stages = [];
  }
  if (stages.length !== 1) return ["red", `${stages.length} files docs/specs/<stage>/SPEC.md, not 1`];
  const stage = stages[0].name;
  part.stage = stage;
  const r = await kids.other(join(project, ".claude", "bin", "trace"), [stage]);
  const line = r.stdout.split("\n").find((l) => /^trace \S+: \d+\/\d+ criteria have tests$/.test(l.trim()))?.trim();
  const [, n, m] = /: (\d+)\/(\d+) /.exec(line ?? "") ?? [];
  if (r.code !== 0) return ["red", line ?? failText(r)];
  if (line === undefined || n !== m || Number(m) === 0) return ["red", line ?? "no line <n>/<n> criteria have tests"];
  return ["ok", line.replace(/^trace /, "")];
}

/** Check 10: `commands.test` of `.claude/gates.json` is set and exits 0. */
async function testsGreen(kids) {
  const project = kids.project;
  const cmd = readJson(join(project, ".claude", "gates.json"))?.commands?.test;
  if (typeof cmd !== "string" || cmd.trim() === "") return ["red", "commands.test of .claude/gates.json is empty"];
  const r = await kids.other("/bin/sh", ["-c", cmd]);
  return r.code === 0 ? ["ok", `${cmd}: exit 0`] : ["red", `${cmd}: exit ${r.code ?? "none"}`];
}

/** Check 11: package.json has the bytes of the fixture's. */
function packageSame(project) {
  const want = readBytes(join(ROOT, "evals", "story", "fixture", "package.json"));
  const have = readBytes(join(project, "package.json"));
  return want !== null && have !== null && want.equals(have) ? ["ok", "the bytes of the fixture"] : ["red", "package.json changed"];
}

/** Check 12: git lists no uncommitted path outside .claude/tmp/ and .agents/accepted/. */
async function nothingUncommitted(kids) {
  const r = await kids.other("git", ["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all"]);
  if (r.code !== 0) return ["red", `git status: ${failText(r)}`];
  const paths = statusPaths(r.stdout).filter((p) => !p.startsWith(".claude/tmp/") && !p.startsWith(".agents/accepted/"));
  return paths.length === 0 ? ["ok", "git status lists nothing else"] : ["red", `uncommitted: ${paths.slice(0, 5).join(", ")}`];
}

/** Checks 6 to 12: all seven run once check 5 is ok; `kids` runs their commands, `record` keeps each check. */
export async function laterChecks(part, kids, planId, record) {
  const project = kids.project;
  const statePath = join(project, ".claude", "tmp", "workflow-runs", `story-${planId}.json`);
  const atEnd = readJson(join(project, ".agents", "switchboard", "story.json"))?.atEnd;
  const state = readJson(statePath);
  const runs = Array.isArray(state?.runs) ? state.runs.filter((r) => r !== null && typeof r === "object") : null;
  const checks = [
    ["tasks left out the end commands", () => tasksLeftOutEnd(atEnd, runs, project)],
    ["end run ran the end commands", () => endRanEnd(atEnd, runs, project)],
    ["second call starts no run", () => secondCall(kids, planId, statePath)],
    ["each criterion has a test", () => traced(kids, part)],
    ["all tests green", () => testsGreen(kids)],
    ["package.json unchanged", () => packageSame(project)],
    ["nothing uncommitted", () => nothingUncommitted(kids)],
  ];
  for (const [name, check] of checks) {
    const [result, detail] = await check();
    record(part, name, result, detail);
  }
}
