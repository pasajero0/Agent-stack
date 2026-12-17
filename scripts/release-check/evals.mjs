// Part evals of the release check: the eval set through the runner, judged by its results file (AC-5, AC-17).
import { existsSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { basename, join } from "node:path";
import { clock, crashText, round2 } from "../eval/common.mjs";
import { DIR, notStarted, ROOT, run, saveResult, say } from "./files.mjs";
import { runPaid } from "./paid.mjs";

const ARGS = ["--runner", "--keep", "--yes"];
const RESULTS = join(ROOT, "evals", "results");

const namesInResults = () => {
  try {
    return readdirSync(RESULTS);
  } catch {
    return [];
  }
};

/** The names in evals/results/ before the eval runner started; null before part evals. */
let namesBefore = null;

/**
 * After a stop or an error of part evals: moves a results file that the eval runner wrote in this call to
 * .claude/tmp/release-check/ (AC-17, AC-24). Returns the new path, or null.
 */
export function moveNewResults() {
  if (namesBefore === null) return null;
  const name = namesInResults().find((n) => n.endsWith(".json") && !namesBefore.includes(n));
  if (name === undefined) return null;
  try {
    renameSync(join(RESULTS, name), join(DIR, name));
    return join(DIR, name);
  } catch {
    return null;
  }
}

/** Reads the results file of the eval runner: `{ file }` or `{ why }`. */
function readResults(path) {
  try {
    const file = JSON.parse(readFileSync(path, "utf8"));
    if (file === null || typeof file !== "object" || !Array.isArray(file.tasks) || typeof file.totals !== "object") {
      return { why: "no tasks or no totals" };
    }
    return { file };
  } catch (e) {
    return { why: e?.code ?? "not JSON" };
  }
}

/** Fills the numbers of the part from the results file; the reason why it did not pass, or null. */
function judge(part, file) {
  const t = file.totals ?? {};
  part.tries = Number.isInteger(t.tries) ? t.tries : 0;
  part.passed = Number.isInteger(t.passed) ? t.passed : 0;
  part.costUsd = typeof t.costUsd === "number" ? round2(t.costUsd) : null;
  part.costUnknownCalls = Number.isInteger(t.costUnknownCalls) ? t.costUnknownCalls : null;
  const tries = file.tasks.flatMap((task) => (Array.isArray(task?.tries) ? task.tries.map((x) => ({ id: task.id, x })) : []));
  part.notPassed = tries.filter(({ x }) => x?.pass !== true).map(({ id, x }) => `${id} ${x?.n}/${file.k}`);
  if (part.notPassed.length > 0) return `not passed: ${part.notPassed.join(", ")}`;
  if (tries.some(({ x }) => x?.outcome === "error")) return "a try has the outcome error";
  if (part.tries <= 0) return "no try ran";
  if (part.passed !== part.tries) return `${part.passed} of ${part.tries} tries passed`;
  return null;
}

/** Part evals (AC-5): `node scripts/eval.mjs --runner --keep --yes` in the repository, with no other option. */
export async function evalsPart() {
  const part = { ...notStarted.evals(), end: "running" };
  run.result.evals = part;
  const started = Date.now();
  run.partStarted = started;
  namesBefore = namesInResults();
  saveResult();
  const r = await runPaid(process.execPath, [join(ROOT, "scripts", "eval.mjs"), ...ARGS], `node scripts/eval.mjs ${ARGS.join(" ")}`, ROOT);
  part.seconds = Math.round((Date.now() - started) / 1000);
  const path = /^results: (.+)$/m.exec(r.stdout)?.[1]?.trim() ?? null;
  part.results = path;
  let reason;
  if (r.code !== 0) reason = crashText(r);
  else if (path === null) reason = "the eval runner printed no results: line";
  else {
    const read = readResults(path);
    reason = read.file !== undefined ? judge(part, read.file) : `the results file cannot be read (${read.why})`;
  }
  if (reason === null) {
    part.end = "pass";
    const cost = `${part.costUnknownCalls > 0 ? "at least " : ""}$${(part.costUsd ?? 0).toFixed(2)}`;
    say(`evals: pass · ${part.passed} of ${part.tries} tries passed · ${cost} · ${clock(part.seconds)} · ${path}`);
  } else {
    // AC-17: a results file of a part that did not pass leaves evals/results/, so a repeat starts on a clean tree.
    // With no results line (a crash after the file was written) the new file of this call is moved.
    let moved = null;
    if (path !== null && existsSync(path)) {
      moved = join(DIR, basename(path));
      renameSync(path, moved);
    } else if (path === null) moved = moveNewResults();
    if (moved !== null) {
      part.results = moved;
      reason += ` · results moved to ${moved}`;
    }
    part.end = "fail";
    say(`evals: fail · ${reason}`);
  }
  part.reason = reason;
  saveResult();
}
