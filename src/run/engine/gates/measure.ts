/**
 * gate:measure (measure2): on the final tree the driver runs the mode's final check, then the measurements: the full
 * test command, `commands.full` (story mode, when set), `.claude/bin/health` and, in story mode,
 * `.claude/bin/trace <stage>`. It judges them by exit code
 * (ADR-0001). All green or skipped: on to gate:accept with no stop. One or more red: one card with every red line and
 * its output tail. Spec: docs/specs/measure2/SPEC.md, AC-1, AC-2, AC-3, AC-6.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CheckRun } from "../../checks.js";
import { RunError } from "../../errors.js";
import { git, headSha } from "../../git.js";
import { hasTaskCommit, isFixId } from "../../task-ids.js";
import type { MeasureName, MeasureResult, Measures } from "../../types.js";
import { A, Facts, GateChanged, invalid, readLine, showCard, type CardInput } from "../card.js";
import { resumeHint, type Ctx, type StepHandler } from "../context.js";
import { runCheckStep } from "../driver-check.js";
import { ask, comment, NO_INPUT, recordGate } from "./common.js";
import { acceptSource, finalCheck, newFixTask } from "./final-check.js";
import { measureEntry } from "../timing.js";
import { changedSince, changedTestFiles, coveredBy, failingTestFiles, headTree, noteGreen, onlyDocuments, ranGreen, testFileCommand } from "../test-files.js";

const LABEL: Record<MeasureName, string> = { tests: "Full tests", full: "Full check", health: "Health", trace: "Trace" };

/** Green, red, or skipped (an empty test command, m7). */
export const isRed = (m: MeasureResult): boolean => !m.skipped && m.exit !== 0;

/** One measurement as a card line (Contract): `Full tests: pnpm test → 0 green`. */
export function measureLine(m: MeasureResult): string {
  if (m.skipped) return `${LABEL[m.name]}: skipped (commands.test is empty)`;
  const note = greenNote(m);
  if (note !== "") return `${LABEL[m.name]}: ${m.cmd} → ${m.exit ?? "?"} green${note}`;
  return `${LABEL[m.name]}: ${m.cmd} → ${m.exit ?? "?"} ${isRed(m) ? "RED" : "green"}`;
}

/** The note after "green" when the measurement did not run on its own (covered or reused), or "" when it ran. */
function greenNote(m: MeasureResult): string {
  if (m.coveredBy !== undefined) return `, covered by commands.full (${m.coveredBy})`;
  if (m.reused !== true) return "";
  return m.reusedFrom !== undefined ? `, reused the earlier green from commit ${m.reusedFrom.slice(0, 7)}` : ", from the last check";
}

/** The measurement commands of the mode, in their order (Contract "Measurements"). */
function commands(ctx: Ctx): { name: MeasureName; cmd: string; what: string; coveredBy?: string }[] {
  const story = ctx.run.mode === "story";
  const full = ctx.cfg.commands.full;
  const out: { name: MeasureName; cmd: string; what: string; coveredBy?: string }[] = [];
  const test = { name: "tests" as const, cmd: ctx.cfg.commands.test, what: "commands.test" };
  if (story && full !== undefined && coveredBy(ctx.projectDir, test.cmd, full)) {
    // ADR 0019 §3: commands.full runs commands.test, so only commands.full runs; the tests line is made from its result.
    out.push({ name: "full", cmd: full, what: "commands.full" }, { ...test, coveredBy: full });
  } else {
    out.push(test);
    if (story && full !== undefined) out.push({ name: "full", cmd: full, what: "commands.full" });
  }
  out.push({ name: "health", cmd: ".claude/bin/health", what: "health" });
  if (story) out.push({ name: "trace", cmd: `.claude/bin/trace ${ctx.run.stage ?? ""}`.trim(), what: "trace" });
  return out;
}

/**
 * One test command of gate:measure. Q1: a command this run already saw green on this clean tree (`tree`) does not
 * run again; one line says so, and its earlier exit 0 is the measurement.
 */
async function testRun(ctx: Ctx, cmd: string, what: string, tree: string | null): Promise<CheckRun & { reused?: boolean }> {
  if (cmd.trim() !== "" && ranGreen(ctx.run, tree, cmd, ctx.projectDir)) {
    const line = `gate:measure: ${what} skipped; it already ran green on this tree in this run`;
    ctx.out(line);
    ctx.progress.line(line);
    return { cmd, exit: 0, skipped: false, tail: "", reused: true };
  }
  const r = await runCheckStep(ctx, cmd, what, { note: { measure: true }, onTimeout: { throw: "gate:measure (tests)" } });
  if (!r.skipped && r.exit === 0) noteGreen(ctx.run, tree, cmd);
  return r;
}

/**
 * The final check, then every measurement, on one tree (AC-1). A timeout stops the run as v04 AC-60 does. `tree` is
 * the HEAD tree when the tree is clean, else null.
 */
async function measure(ctx: Ctx, source: string, tree: string | null): Promise<Measures> {
  const f = await finalCheck(ctx);
  const results: MeasureResult[] = [];
  for (const c of commands(ctx)) {
    const script = c.name === "health" || c.name === "trace" ? c.name : null;
    // measure2 AC-8 (m1): a harness script that is not there cannot be measured.
    if (script !== null && !existsSync(join(ctx.projectDir, ".claude", "bin", script))) {
      throw new RunError(`The harness has no .claude/bin/${script}: run agent-stack update, then commit .claude/.`, 1);
    }
    let r: CheckRun & { reused?: boolean; reusedFrom?: string };
    if (c.coveredBy !== undefined) {
      // The covering commands.full ran just before. Green: the tests are green on the same tree. Red: its line shows.
      // No commands.testFile run here: commands.full ran commands.test, which runs every test file, changed ones too.
      const fr = results.find((x) => x.name === "full");
      if (fr === undefined || fr.skipped || fr.exit !== 0) continue;
      noteGreen(ctx.run, tree, c.cmd);
      results.push({ name: "tests", cmd: c.cmd, exit: 0, skipped: false, tail: "", coveredBy: c.coveredBy });
      continue;
    } else if (c.name === "tests") {
      r = await testRun(ctx, c.cmd, c.what, tree);
      // Q1: every test file the run added or changed, once, with commands.testFile; a red one is the measurement.
      if (r.skipped || r.exit === 0) {
        const fileCmd = testFileCommand(ctx.cfg.commands.testFile, changedTestFiles(ctx.projectDir, ctx.run.baseCommit, ctx.cfg.testGlobs));
        if (fileCmd !== "") {
          const fr = await testRun(ctx, fileCmd, "commands.testFile", tree);
          if (!fr.skipped && (r.skipped || fr.exit !== 0)) r = fr;
        }
      }
    } else {
      // health and trace always run. The full check is reused only when the last one of this run was green and the
      // clean tree changed since its commit in documents only.
      // The command is stored with the commit: gates.json can be outside git, so a changed commands.full is not
      // seen in the change, and only the same command may reuse the green.
      const from = c.name === "full" && tree !== null && ctx.run.fullGreenCmd === c.cmd ? ctx.run.fullGreenCommit : undefined;
      const since = from === undefined ? null : changedSince(ctx.projectDir, from);
      if (from !== undefined && since !== null && onlyDocuments(since, ctx.cfg.testGlobs)) {
        const line = `gate:measure: ${c.what} skipped; it ran green on ${from.slice(0, 7)} and only documents changed since`;
        ctx.out(line);
        ctx.progress.line(line);
        r = { cmd: c.cmd, exit: 0, skipped: false, tail: "", reused: true, reusedFrom: from };
      } else {
        // After a red full check of this run that named red test files, those files run first (same command only).
        let narrow: CheckRun | null = null;
        const red = ctx.run.fullRed;
        if (c.name === "full" && red !== undefined && red.cmd === c.cmd) {
          const fileCmd = testFileCommand(ctx.cfg.commands.testFile, red.files);
          if (fileCmd !== "") {
            const fr = await runCheckStep(ctx, fileCmd, "commands.testFile", {
              note: { measure: true },
              onTimeout: { throw: "gate:measure (full)" },
            });
            if (!fr.skipped && fr.exit !== 0) {
              narrow = fr;
              const again = failingTestFiles(ctx.projectDir, fr.failing, ctx.cfg.testGlobs);
              if (again.length > 0) ctx.run.fullRed = { cmd: c.cmd, files: again };
            }
          }
        }
        if (narrow !== null) {
          r = narrow;
        } else {
          r = await runCheckStep(ctx, c.cmd, c.what, {
            note: { measure: true },
            onTimeout: { throw: `gate:measure (${c.name})` },
          });
          if (c.name === "full") {
            const files = !r.skipped && r.exit !== 0 ? failingTestFiles(ctx.projectDir, r.failing, ctx.cfg.testGlobs) : [];
            if (files.length > 0) ctx.run.fullRed = { cmd: c.cmd, files };
            else delete ctx.run.fullRed;
          }
        }
        if (c.name === "full") {
          if (!r.skipped && r.exit === 0 && tree !== null) {
            ctx.run.fullGreenCommit = source;
            ctx.run.fullGreenCmd = c.cmd;
            noteGreen(ctx.run, tree, c.cmd);
          } else {
            delete ctx.run.fullGreenCommit;
            delete ctx.run.fullGreenCmd;
          }
        }
      }
    }
    // measure2 AC-8: exit 2 of health or trace means "cannot run", not red (m6: a test command's 2 is red).
    if (script !== null && !r.skipped && r.exit === 2) {
      throw new RunError(`gate:measure: \`${c.cmd}\` exited 2 (.claude/bin/${script} could not run). Fix it, then ${resumeHint(ctx.run.id)} runs the measurements again.\n${r.tail}`, 1);
    }
    // Only a red measurement keeps its tail: the card shows it, and a green output stays out of the run file.
    const red = !r.skipped && r.exit !== 0;
    results.push({ name: c.name, cmd: r.cmd.trim() === "" ? c.cmd : r.cmd, exit: r.skipped ? null : r.exit, skipped: r.skipped, tail: red ? r.tail : "", ...(r.reused === true ? { reused: true } : {}), ...(r.reusedFrom !== undefined ? { reusedFrom: r.reusedFrom } : {}) });
  }
  return { source, final: f === null ? null : { cmd: f.cmd, exit: f.exit, tail: f.tail }, results };
}

/** The gate:measure card (Contract): one line per measurement, the output tail under each red one. */
function measureCard(ctx: Ctx, m: Measures): CardInput {
  const { run } = ctx;
  const f = new Facts();
  const red = m.results.filter(isRed);
  for (const r of m.results) {
    f.add(measureLine(r));
    if (isRed(r) && r.tail !== "") f.whole(r.tail);
  }
  return {
    gate: "measure",
    title: `Measure: ${run.mode === "story" ? (run.stage ?? "story") : "task"} · ${red.length} red`,
    facts: f.list,
    keep: f.keep,
    prompts: [
      {
        text: "the measurements failed",
        default: null,
        answers: [
          { key: "f", word: "fix", follows: "text", label: "fix (a text follows; it becomes a fix task)" },
          { key: "a", word: "accept", follows: "text", label: "accept (a reason follows)" },
          A.cancel,
        ],
      },
    ],
    source: m.source,
    hint: resumeHint(run.id),
  };
}

/** Q1: the `over limit: <file> ... now <n> limit <L>` lines of a health tail as `file:n`, sorted; empty when none. */
export function overLimitFiles(tail: string): string[] {
  const out: string[] = [];
  for (const line of tail.split(/\r?\n/)) {
    const m = /over limit: (\S+) .*\bnow (\d+) limit \d+/.exec(line);
    if (m) out.push(`${m[1]}:${m[2]}`);
  }
  return out.sort();
}

/**
 * Q1: true when every change of the tree from source `from` to source `to` is a commit of a fix task of this run:
 * both sources are clean commits (no uncommitted change), `from` is an ancestor of `to`, and no other commit is between.
 */
function onlyFixCommits(ctx: Ctx, from: string, to: string): boolean {
  if (from.includes("+") || to.includes("+")) return false;
  const dir = ctx.projectDir;
  if (!git(dir, ["merge-base", "--is-ancestor", from, to]).ok) return false;
  const fixes = new Set(ctx.run.tasks.filter((t) => isFixId(t.id) && hasTaskCommit(t)).map((t) => t.commit));
  const between = git(dir, ["rev-list", `${from}..${to}`]);
  if (!between.ok) return false;
  const shas = between.stdout.split(/\r?\n/).map((s) => s.trim()).filter((s) => s !== "");
  return shas.length > 0 && shas.every((s) => fixes.has(s));
}

/**
 * Q1: the reason of the accept this red result repeats, or null. It repeats when the last gate:measure record is an
 * accept, only fix task commits changed the tree since it, health is the only red measurement in both, and the same
 * files are over the limit with the same line counts.
 */
function acceptedAgain(ctx: Ctx, before: Measures, now: Measures): string | null {
  const last = ctx.run.gates.filter((g) => g.gate === "gate:measure").at(-1);
  if (last === undefined || last.decision !== "accept") return null;
  if (!onlyFixCommits(ctx, before.source, now.source)) return null;
  const onlyHealth = (m: Measures): MeasureResult | null => {
    const red = m.results.filter(isRed);
    return red.length === 1 && red[0]?.name === "health" ? red[0] : null;
  };
  const a = onlyHealth(before);
  const b = onlyHealth(now);
  if (a === null || b === null) return null;
  const was = overLimitFiles(a.tail);
  if (was.length === 0 || was.join("\n") !== overLimitFiles(b.tail).join("\n")) return null;
  return last.comment ?? "";
}

export const measureGate: StepHandler = async (ctx) => {
  const source = acceptSource(ctx.projectDir);
  // The kept measurements of this source are not run again.
  const kept = ctx.run.measures;
  // measure2 AC-9: a source other than the kept one measures again before any answer.
  const changed = kept !== undefined && kept.source !== source;
  // Q1: the HEAD tree when nothing is uncommitted (acceptSource is then the HEAD commit), else null.
  const tree = source === headSha(ctx.projectDir) ? headTree(ctx.projectDir) : null;
  // F1: the measurements are work, in their own `measure` entry. The gate entry holds waiting only once the card is
  // shown (a resume at this card), so an entry opened for this visit is replaced.
  const waited = ctx.run.card?.gate === "measure";
  const m = kept !== undefined && !changed ? kept : await measureEntry(ctx.run, "gate:measure", waited, () => measure(ctx, source, tree));
  ctx.run.measures = m;
  // AC-2: every measurement green or skipped; a red final check keeps its answers on gate:accept (A6).
  // A changed source: the answers were meant for another card; gate:accept refuses them as v04 AC-68 does.
  if (!m.results.some(isRed)) {
    // K5: gate:measure no longer writes greenTree and greenTestCmd; no code read them (base-check reads `greenRuns`).
    return { type: "measured", unseen: changed };
  }
  // Q1: the human accepted this same red health with a reason; only fix task commits changed the tree. Keep the answer.
  // Any other change (a hand edit, another commit) shows the card again, and v04 AC-68 refuses an --answer below.
  const kept0 = changed ? kept : undefined;
  const accepted = kept0 === undefined ? null : acceptedAgain(ctx, kept0, m);
  if (accepted !== null) {
    recordGate(ctx, "gate:measure", "accept", accepted);
    const line = `gate:measure: the same files are over the limit with the same line counts as at the accepted answer; the answer stays (${accepted})`;
    ctx.out(line);
    ctx.progress.line(line);
    return { type: "measured", unseen: true };
  }
  showCard(ctx, measureCard(ctx, m));
  // v04 AC-68: the card of the new source was not seen yet, so an --answer is refused.
  if (changed && ctx.answering) throw new GateChanged(resumeHint(ctx.run.id));
  for (;;) {
    const a = await ask(ctx, "measure> ");
    if (a === null) return NO_INPUT;
    const s = readLine(ctx, a.trim());
    if (s === null) continue;
    if (s === "c") {
      recordGate(ctx, "gate:measure", "cancel");
      return { type: "cancel" };
    }
    // measure2 AC-4: f <text> sends the result back as a fix task; the text asked for when missing, as `r` does.
    if (/^f(\s|$)/.test(s)) {
      const c = await comment(ctx, s);
      if (c === null) return NO_INPUT;
      recordGate(ctx, "gate:measure", "fix", c);
      const tails = m.results.filter(isRed).map((r) => (r.tail === "" ? measureLine(r) : `${measureLine(r)}\n${r.tail}`));
      const feedback = [`The human sent the result back at gate:measure: ${c}`, ...tails].join("\n");
      return { type: "reject", task: newFixTask(ctx, c, feedback) };
    }
    // measure2 AC-5, AC-7: a <reason> accepts the red result; a blank reason is refused and nothing is recorded.
    if (/^a(\s|$)/.test(s)) {
      const reason = s.slice(1).replace(/[\r\n]+/g, " ").trim();
      if (reason === "") {
        invalid(ctx, "Give a reason after a, for example: a the health limit is known.");
        continue;
      }
      recordGate(ctx, "gate:measure", "accept", reason);
      return { type: "measured" };
    }
    invalid(ctx, "Answer f (fix, then a text), a (accept, then a reason) or c (cancel).");
  }
};
