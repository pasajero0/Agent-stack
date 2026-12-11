/**
 * gate:measure, running one measurement: the test command (with its changed test files), the tests line covered by
 * `commands.full`, the full check (reused, narrowed to the red files, or whole), health and trace. It returns the
 * run of the measurement; gate:measure builds the result and the card. Spec: docs/specs/measure2/SPEC.md.
 */
import type { CheckRun } from "../../blocks/check/checks.js";
import type { MeasureName, MeasureResult } from "../../core/types/types.js";
import type { Ctx } from "../../adapters/run/context.js";
import { runCheckParts, runCheckStep } from "../../blocks/check/driver-check.js";
import { isTestFile } from "../../blocks/check/frozen.js";
import { readByTests } from "../../blocks/check/related-files.js";
import { changedSince, changedTestFiles, failingTestFiles, noteGreen, ranGreen, testFileCommands, testFileTargets } from "../../blocks/check/test-files.js";

/** One measurement command of the mode (Contract "Measurements"). */
export interface MeasureCmd {
  name: MeasureName;
  cmd: string;
  what: string;
  coveredBy?: string;
}

/** The run of one measurement, with the notes that it did not run on its own. */
type MeasureRun = CheckRun & { reused?: boolean; reusedFrom?: string; coveredBy?: string };

/**
 * One test command of gate:measure. Q1: a command this run already saw green on this clean tree (`tree`) does not
 * run again; one line says so, and its earlier exit 0 is the measurement.
 */
async function testRun(ctx: Ctx, cmds: string[], what: string, tree: string | null): Promise<CheckRun & { reused?: boolean }> {
  // Defect 149: a split file command is several commands; the green of each is noted, and the run is reused when all are.
  const cmd = cmds.join(" ; ");
  if (cmd.trim() !== "" && cmds.every((c) => ranGreen(ctx.run, tree, c, ctx.projectDir))) {
    const line = `gate:measure: ${what} skipped; it already ran green on this tree in this run`;
    ctx.out(line);
    ctx.progress.line(line);
    return { cmd, exit: 0, skipped: false, tail: "", reused: true };
  }
  const r = await runCheckParts(ctx, cmds, what, { note: { measure: true }, onTimeout: { throw: "gate:measure (tests)" } });
  if (!r.skipped && r.exit === 0) for (const c of cmds) noteGreen(ctx.run, tree, c);
  return r;
}

/** The tests measurement: commands.test, then every test file the run added or changed (Q1). */
async function testsRun(ctx: Ctx, c: MeasureCmd, tree: string | null): Promise<MeasureRun> {
  let r: MeasureRun = await testRun(ctx, [c.cmd], c.what, tree);
  // Q1: every test file the run added or changed, once, with commands.testFile; a red one is the measurement.
  if (r.skipped || r.exit === 0) {
    const fileCmds = testFileCommands(ctx.cfg.commands.testFile, testFileTargets(changedTestFiles(ctx.projectDir, ctx.run.baseCommit, ctx.cfg.testGlobs), ctx.cfg.testGlobs));
    if (fileCmds.length > 0) {
      const fr = await testRun(ctx, fileCmds, "commands.testFile", tree);
      if (!fr.skipped && (r.skipped || fr.exit !== 0)) r = fr;
    }
  }
  return r;
}

/**
 * The earlier green of the full check, reused when the last full check of this run was green and the clean tree
 * changed since its commit in only documents that no test reads (#146); else null.
 */
function reusedFull(ctx: Ctx, c: MeasureCmd, tree: string | null): MeasureRun | null {
  // The command is stored with the commit: gates.json can be outside git, so a changed commands.full is not
  // seen in the change, and only the same command may reuse the green.
  const from = c.name === "full" && tree !== null && ctx.run.fullGreenCmd === c.cmd ? ctx.run.fullGreenCommit : undefined;
  if (from === undefined) return null;
  const since = changedSince(ctx.projectDir, from);
  if (since === null) return null;
  // A file that is not a document (or is a test file) always blocks; a document blocks when a test reads it (#146).
  const isDoc = (p: string): boolean => /\.(md|txt|rst)$/i.test(p) && !isTestFile(ctx.cfg.testGlobs, p);
  const blocked = [...since.filter((p) => !isDoc(p)), ...readByTests(ctx.projectDir, since.filter(isDoc), ctx.cfg.testGlobs)];
  if (blocked.length > 0) {
    const why = `gate:measure: ${c.what} runs again; the green is not reused because of ${blocked.join(", ")}`;
    ctx.out(why);
    ctx.progress.line(why);
    return null;
  }
  const line = `gate:measure: ${c.what} skipped; it ran green on ${from.slice(0, 7)} and only documents that no test reads changed since`;
  ctx.out(line);
  ctx.progress.line(line);
  return { cmd: c.cmd, exit: 0, skipped: false, tail: "", reused: true, reusedFrom: from };
}

/**
 * After a red full check of this run that named red test files, those files run first (same command only). Returns
 * their red run, or null when they are green or there is nothing to narrow to.
 */
async function narrowedFull(ctx: Ctx, c: MeasureCmd): Promise<CheckRun | null> {
  const red = ctx.run.fullRed;
  if (red === undefined || red.cmd !== c.cmd) return null;
  const fileCmds = testFileCommands(ctx.cfg.commands.testFile, red.files);
  if (fileCmds.length === 0) return null;
  const fr = await runCheckParts(ctx, fileCmds, "commands.testFile", {
    note: { measure: true },
    onTimeout: { throw: "gate:measure (full)" },
  });
  if (fr.skipped || fr.exit === 0) return null;
  const again = failingTestFiles(ctx.projectDir, fr.failing, ctx.cfg.testGlobs);
  if (again.length > 0) ctx.run.fullRed = { cmd: c.cmd, files: again };
  return fr;
}

/** Records the full check's result in the run: its red test files after a whole run, and its green commit. */
function noteFull(ctx: Ctx, c: MeasureCmd, r: CheckRun, source: string, tree: string | null, whole: boolean): void {
  if (whole) {
    const files = !r.skipped && r.exit !== 0 ? failingTestFiles(ctx.projectDir, r.failing, ctx.cfg.testGlobs) : [];
    if (files.length > 0) ctx.run.fullRed = { cmd: c.cmd, files };
    else delete ctx.run.fullRed;
  }
  if (!r.skipped && r.exit === 0 && tree !== null) {
    ctx.run.fullGreenCommit = source;
    ctx.run.fullGreenCmd = c.cmd;
    noteGreen(ctx.run, tree, c.cmd);
  } else {
    delete ctx.run.fullGreenCommit;
    delete ctx.run.fullGreenCmd;
  }
}

/** The full check (reused, narrowed or whole), health or trace. Health and trace always run. */
async function fullRun(ctx: Ctx, c: MeasureCmd, source: string, tree: string | null): Promise<MeasureRun> {
  const reused = reusedFull(ctx, c, tree);
  if (reused !== null) return reused;
  const narrow = c.name === "full" ? await narrowedFull(ctx, c) : null;
  const r =
    narrow ??
    (await runCheckStep(ctx, c.cmd, c.what, {
      note: { measure: true },
      onTimeout: { throw: `gate:measure (${c.name})` },
    }));
  if (c.name === "full") noteFull(ctx, c, r, source, tree, narrow === null);
  return r;
}

/**
 * Runs one measurement. `done` holds the results so far. Returns null when the tests line is covered by a commands.full
 * that was not green: the line is left out, the red full line shows.
 */
export async function runMeasurement(ctx: Ctx, c: MeasureCmd, source: string, tree: string | null, done: MeasureResult[]): Promise<MeasureRun | null> {
  if (c.coveredBy !== undefined) {
    // The covering commands.full ran just before. Green: the tests are green on the same tree. Red: its line shows.
    // No commands.testFile run here: commands.full ran commands.test, which runs every test file, changed ones too.
    const fr = done.find((x) => x.name === "full");
    if (fr === undefined || fr.skipped || fr.exit !== 0) return null;
    noteGreen(ctx.run, tree, c.cmd);
    return { cmd: c.cmd, exit: 0, skipped: false, tail: "", coveredBy: c.coveredBy };
  }
  return c.name === "tests" ? testsRun(ctx, c, tree) : fullRun(ctx, c, source, tree);
}
