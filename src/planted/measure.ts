/** The planted measure: the copy, the tests part, the reviewer part, the table and the results file. Exit 0 complete, 2 incomplete. */
import { realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { toolVersion } from "../shared/tool-version.js";
import type { PlantedSettings } from "../switchboard/run-config.js";
import { makeCopy, removeCopy, type Copy } from "./copy.js";
import { USD_PER_CALL } from "./estimate.js";
import type { PlantedEntry } from "./list.js";
import { makeRedactor, redactDeep } from "./redact.js";
import type { Redactor } from "./redact.js";
import { repoState, writeResults, type ResultsDoc } from "./results.js";
import { reviewerPart } from "./reviewer-part.js";
import { buildRows, tableLines } from "./table.js";
import { testsPart } from "./tests-part.js";
import type { BaseInput, CallRecord, DefectRecord } from "./types.js";

export interface MeasureInput {
  /** The real repository: read, and the results file is written into it. Nothing else. */
  realDir: string;
  entries: PlantedEntry[];
  bases: Map<string, BaseInput>;
  settings: PlantedSettings;
  /** The stop signal of the program (a human pressed Ctrl-C). */
  signal: AbortSignal | undefined;
  /** The clock in ms; a test gives its own, so it needs no wait. */
  now: (() => number) | undefined;
  out: (line: string) => void;
  /** Extra environment of the model process; also where `AGENT_STACK_CLAUDE` is read. */
  env: Record<string, string> | undefined;
}

const realOrSame = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

/** The records of both parts in list order, one for each defect that either part reached. */
function merge(entries: PlantedEntry[], tests: DefectRecord[], reviews: DefectRecord[]): DefectRecord[] {
  const byId = (list: DefectRecord[]): Map<string, DefectRecord> => new Map(list.map((r) => [r.id, r]));
  const t = byId(tests);
  const r = byId(reviews);
  return entries.flatMap((e): DefectRecord[] => {
    const a = t.get(e.id);
    const b = r.get(e.id);
    return a === undefined && b === undefined ? [] : [{ ...a, ...b, id: e.id, type: e.type }];
  });
}

const costOf = (records: DefectRecord[]): number =>
  Math.round(records.reduce((sum, r) => sum + (r.report?.costUsd ?? 0) + (r.noReport?.costUsd ?? 0), 0) * 1e6) / 1e6;

/** The signal of the parts: aborted by the signal of the program or by a limit. */
function linkedStop(outside: AbortSignal | undefined): { stop: AbortController; dispose: () => void } {
  const stop = new AbortController();
  const fromOutside = (): void => stop.abort();
  if (outside?.aborted === true) stop.abort();
  else outside?.addEventListener("abort", fromOutside, { once: true });
  return { stop, dispose: () => outside?.removeEventListener("abort", fromOutside) };
}

/** AC-11: the dollars spent and the limit that stopped the measure, if one did. */
interface Limiter {
  /** Before each check and each reviewer call: aborts the signal when the next call could pass the dollars, or the minutes are over. */
  before: () => void;
  after: (call: CallRecord) => void;
  limit: string | undefined;
}

function limiter(settings: PlantedSettings, clock: { now: () => number; started: number }, stop: AbortController): Limiter {
  let spent = 0;
  /** The highest cost of a call so far; the estimate of the next call (answer A1) until a call has ended. */
  let dearest: number | undefined;
  const l: Limiter = {
    limit: undefined,
    before: () => {
      if (stop.signal.aborted) return;
      if (spent + (dearest ?? USD_PER_CALL) > settings.maxUsd) l.limit = "limit: planted.maxUsd";
      else if (clock.now() - clock.started >= settings.maxMin * 60_000) l.limit = "limit: planted.maxMin";
      if (l.limit !== undefined) stop.abort();
    },
    after: (call) => {
      spent += call.costUsd;
      dearest = Math.max(dearest ?? 0, call.costUsd);
    },
  };
  return l;
}

/** The records of the two parts; filled as each part ends, so an error keeps what was done. */
interface Parts {
  tests: DefectRecord[];
  reviews: DefectRecord[];
}

async function runParts(input: MeasureInput, copy: Copy, run: { id: string; signal: AbortSignal; guard: Limiter }, parts: Parts): Promise<void> {
  const { entries, bases } = input;
  const { id: runId, signal, guard } = run;
  parts.tests = await testsPart({ copy, entries, bases, runId, signal, before: guard.before });
  if (signal.aborted) return;
  parts.reviews = await reviewerPart({ copy, entries, bases, runId, signal, before: guard.before, after: guard.after, ...(input.env === undefined ? {} : { env: input.env }) });
}

const TEMP_PLACES = (): { tmp: string; tmpReal: string; home: string } => ({ tmp: tmpdir(), tmpReal: realOrSame(tmpdir()), home: homedir() });

/**
 * Makes the copy, runs the tests part, then the reviewer part, then prints the table and writes the results file. Before each
 * check and each reviewer call, a limit (dollars, minutes) starts nothing more; so does the signal. The copy is removed on every
 * path. Returns 0 when complete, 2 when not.
 */
export async function measure(input: MeasureInput): Promise<number> {
  const clock = { now: input.now ?? Date.now, started: (input.now ?? Date.now)() };
  const state = repoState(input.realDir);
  const link = linkedStop(input.signal);
  const guard = limiter(input.settings, clock, link.stop);
  const parts: Parts = { tests: [], reviews: [] };
  let redact = makeRedactor(input.bases.values(), TEMP_PLACES());
  let copy: Copy | undefined;
  let failure: string | undefined;
  try {
    copy = makeCopy(input.realDir);
    const here = { repo: copy.repo, repoReal: realOrSame(copy.repo), dir: copy.dir, dirReal: realOrSame(copy.dir) };
    redact = makeRedactor(input.bases.values(), { ...TEMP_PLACES(), ...here });
    await runParts(input, copy, { id: `planted-${clock.started}`, signal: link.stop.signal, guard }, parts);
  } catch (e) {
    failure = `error: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    link.dispose();
    if (copy !== undefined) removeCopy(copy);
  }
  const reason = failure ?? guard.limit ?? (link.stop.signal.aborted ? "aborted" : undefined);
  return finish({ ...input, clock, redact, state, parts, reason });
}

interface Finish extends MeasureInput {
  clock: { now: () => number; started: number };
  redact: Redactor;
  state: { commit: string; dirty: boolean };
  parts: Parts;
  reason: string | undefined;
}

/** Builds the table, writes the results file and prints both. */
function finish(f: Finish): number {
  const records = merge(f.entries, f.parts.tests, f.parts.reviews);
  const finished = f.clock.now();
  const costUsd = costOf(records);
  const durationSec = Math.max(0, Math.round(finished - f.clock.started) / 1000);
  const doc: ResultsDoc = {
    version: 1,
    startedAt: new Date(f.clock.started).toISOString(),
    finishedAt: new Date(finished).toISOString(),
    agentStack: toolVersion(),
    commit: f.state.commit,
    dirty: f.state.dirty,
    complete: f.reason === undefined,
    reason: f.reason ?? null,
    limits: { maxUsd: f.settings.maxUsd, maxMin: f.settings.maxMin },
    costUsd,
    durationSec,
    defects: records,
    rows: buildRows(records),
  };
  let written: { path: string } | { error: string };
  try {
    written = { path: writeResults(f.realDir, redactDeep(doc, f.redact), new Date(f.clock.started)) };
  } catch (e) {
    written = { error: e instanceof Error ? e.message : String(e) };
  }
  const say = (line: string, mode: "free" | "paths" = "paths"): void => f.out(f.redact(line, mode));
  for (const line of tableLines(records, { costUsd, durationSec, commit: f.state.commit, version: toolVersion() })) say(line);
  if (f.reason !== undefined) say(`not complete: ${f.reason}`, "free");
  if ("error" in written) {
    say(`results: not written: ${written.error}`, "free");
    return 2;
  }
  say(`results: ${written.path}`);
  return f.reason === undefined ? 0 : 2;
}
