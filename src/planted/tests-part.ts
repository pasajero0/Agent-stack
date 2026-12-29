/** The tests part of the measure: the checks of a task on the clean copy, then on each defect alone. Starts no model. */
import { directImporters, relatedCommand } from "../checks/related-files.js";
import { runCheck, type CheckRun } from "../checks/run-check.js";
import { loadRunnerConfig, plantedSettings, type PlantedSettings, type RunnerConfig } from "../switchboard/run-config.js";
import { restore, type Copy } from "./copy.js";
import type { PlantedEntry } from "./list.js";
import { findsOnce, plant } from "./plant.js";
import type { BaseInput, DefectRecord } from "./types.js";

export interface TestsPartInput {
  copy: Copy;
  entries: PlantedEntry[];
  bases: Map<string, BaseInput>;
  /** The run mark: each check gets it as `AGENT_STACK_RUN`. */
  runId: string;
  signal?: AbortSignal;
  /** Called before each check; the measure may abort the signal there (a limit). */
  before?: () => void;
}

type Tests = NonNullable<DefectRecord["tests"]>;

/** What every step of the part needs. */
interface Ctx {
  copy: Copy;
  cfg: RunnerConfig;
  settings: PlantedSettings;
  bases: Map<string, BaseInput>;
  check: (cmd: string) => Promise<CheckRun>;
  /** The files whose `related` run on the clean copy was red (or stopped at its limit). */
  relatedBase: Map<string, boolean>;
}

const isRed = (r: CheckRun): boolean => r.exit !== 0 || r.timedOut === true;
const redNote = (name: string, r: CheckRun): string => `baseline red: ${name} (exit ${r.exit})`;

/** What the clean copy at HEAD says: the note of the first red check of prepare, lint, test; the bases whose verify is red. */
interface Baseline {
  note?: string;
  redVerify: Set<string>;
}

/** The clean copy at HEAD: prepare once, then lint, the verify of each base, test. Undefined when the signal aborted. */
async function cleanChecks(ctx: Ctx, baseIds: string[]): Promise<Baseline | undefined> {
  const { cfg } = ctx;
  const pre = await ctx.check(ctx.settings.prepare);
  if (pre.aborted === true) return undefined;
  if (isRed(pre)) return { note: redNote("planted.prepare", pre), redVerify: new Set() };
  const lint = await ctx.check(cfg.commands.lint);
  const verifies = new Map<string, CheckRun>();
  for (const id of baseIds) verifies.set(id, await ctx.check(ctx.bases.get(id)?.verify ?? ""));
  const test = await ctx.check(cfg.commands.test);
  if ([lint, test, ...verifies.values()].some((r) => r.aborted === true)) return undefined;
  const redVerify = new Set([...verifies].filter(([, r]) => isRed(r)).map(([id]) => id));
  const note = isRed(lint) ? redNote("lint", lint) : isRed(test) ? redNote("test", test) : undefined;
  return { ...(note === undefined ? {} : { note }), redVerify };
}

/** `commands.related` on the direct importers of the file, after a clean run for that file. Undefined when the signal aborted. */
async function relatedOutcome(ctx: Ctx, e: PlantedEntry): Promise<Tests | undefined> {
  const importers = directImporters(ctx.copy.repo, [e.file], ctx.cfg.testGlobs);
  if (importers.length === 0) return { outcome: "survived", note: "no related test" };
  const cmd = relatedCommand(ctx.settings.related, importers);
  if (cmd === "") return { outcome: "survived", note: "no related command" };
  if (!ctx.relatedBase.has(e.file)) {
    restore(ctx.copy, ctx.copy.head);
    const clean = await ctx.check(cmd);
    if (clean.aborted === true) return undefined;
    ctx.relatedBase.set(e.file, isRed(clean));
    plant(ctx.copy.repo, e);
  }
  if (ctx.relatedBase.get(e.file) === true) return { outcome: "survived", note: "baseline red: related" };
  const r = await ctx.check(cmd);
  if (r.aborted === true) return undefined;
  if (r.timedOut === true) return { outcome: "survived", note: "related timeout" };
  return isRed(r) ? { outcome: "related only" } : { outcome: "survived" };
}

/** Plants `e`, runs lint, the verify of its base and test, and stops at the first red one; a survivor gets `related`. Undefined when the signal aborted. */
async function plantedOutcome(ctx: Ctx, e: PlantedEntry): Promise<Tests | undefined> {
  plant(ctx.copy.repo, e);
  const steps = [
    { name: "lint", cmd: ctx.cfg.commands.lint },
    { name: "verify", cmd: ctx.bases.get(e.base)?.verify ?? "" },
    { name: "test", cmd: ctx.cfg.commands.test },
  ] as const;
  for (const s of steps) {
    const r = await ctx.check(s.cmd);
    if (r.aborted === true) return undefined;
    if (r.timedOut === true) return { outcome: "timeout", note: s.name };
    if (r.exit !== 0) return { outcome: s.name };
  }
  return relatedOutcome(ctx, e);
}

/**
 * One record for each defect, in list order; fewer when the signal aborted. A stale entry is not planted. A red check on
 * the clean copy plants nothing: `baseline red`. The copy is at `copy.head` when the part ends.
 */
export async function testsPart(input: TestsPartInput): Promise<DefectRecord[]> {
  const { copy, entries, bases, runId, signal } = input;
  const cfg = loadRunnerConfig(copy.repo);
  const check = (cmd: string): Promise<CheckRun> => {
    input.before?.();
    return runCheck(cmd, copy.repo, cfg.checkTimeoutMin * 60_000, signal, { AGENT_STACK_RUN: runId });
  };
  const ctx: Ctx = { copy, cfg, settings: plantedSettings(copy.repo), bases, check, relatedBase: new Map() };
  const baseline = await cleanChecks(ctx, [...new Set(entries.map((e) => e.base))]);
  if (baseline === undefined) return [];

  const out: DefectRecord[] = [];
  for (const e of entries) {
    if (signal?.aborted === true) break;
    const rec: DefectRecord = { id: e.id, type: e.type };
    const note = baseline.note ?? (baseline.redVerify.has(e.base) ? `baseline red: verify ${e.base}` : undefined);
    if (!findsOnce(copy.repo, e)) out.push({ ...rec, stale: true });
    else if (note !== undefined) out.push({ ...rec, tests: { outcome: "baseline red", note } });
    else {
      const tests = await plantedOutcome(ctx, e);
      if (tests === undefined) break;
      out.push({ ...rec, tests });
      restore(copy, copy.head);
    }
  }
  return out;
}
