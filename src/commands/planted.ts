/**
 * `agent-stack planted [--yes]`: measures the tests and the reviewer on planted defects, in a temp copy of this repository.
 * Exit 0: complete; 1: refused before the copy; 2: incomplete. Spec: docs/specs/planted1/SPEC.md.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { abortOnSignals } from "../adapters/process/signals.js";
import { baseProblems, readBase } from "../planted/bases.js";
import { estimateLine, estimateOf } from "../planted/estimate.js";
import { listProblems, type PlantedEntry } from "../planted/list.js";
import { measure } from "../planted/measure.js";
import type { BaseInput } from "../planted/types.js";
import { RunError } from "../shared/errors.js";
import { plantedSettings, type PlantedSettings } from "../switchboard/run-config.js";
import { askHuman } from "../utils/ask-human.js";
import { outOf } from "../utils/out-of.js";

/** The planted list, relative to the repository. */
const LIST_FILE = "evals/planted/defects.json";

export interface PlantedOptions {
  yes?: boolean;
}

/** What a test gives in place of the real thing. */
export interface PlantedIo {
  projectDir?: string;
  out?: (line: string) => void;
  /** Whether there is a terminal to ask in; default `process.stdin.isTTY`. */
  tty?: boolean;
  ask?: (question: string) => Promise<string>;
  /** The stop signal; default: the signals of the program. */
  signal?: AbortSignal;
  now?: () => number;
  env?: Record<string, string>;
}

/** The planted list and the problems of the list and of the bases; each problem is one line. */
function readInputs(dir: string, settings: PlantedSettings): { entries: PlantedEntry[]; bases: Map<string, BaseInput>; problems: string[] } {
  const none = { entries: [], bases: new Map<string, BaseInput>() };
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(resolve(dir, LIST_FILE), "utf8"));
  } catch {
    return { ...none, problems: [`${LIST_FILE}: the planted list is missing or is not JSON`] };
  }
  const problems = listProblems(value);
  if (problems.length > 0) return { ...none, problems };
  const entries = value as PlantedEntry[];
  const more = baseProblems(entries, settings.bases, dir);
  const bases = new Map<string, BaseInput>();
  for (const id of new Set(entries.map((e) => e.base))) {
    const b = readBase(resolve(dir, settings.bases), id);
    if (b !== undefined) bases.set(id, b);
  }
  return { entries, bases, problems: more };
}

/** Whether the human says start: `--yes`, or `y`/`yes` at a terminal. Prints `not started` when not. */
async function approved(options: PlantedOptions, io: PlantedIo, out: (line: string) => void): Promise<boolean> {
  if (options.yes === true) return true;
  if ((io.tty ?? process.stdin.isTTY) !== true) {
    out("not started: there is no terminal to ask in; run: agent-stack planted --yes");
    return false;
  }
  const answer = (await (io.ask ?? askHuman)("Start? [y/N] ")).trim().toLowerCase();
  if (answer === "y" || answer === "yes") return true;
  out("not started");
  return false;
}

interface Ready {
  settings: PlantedSettings;
  entries: PlantedEntry[];
  bases: Map<string, BaseInput>;
}

/** The settings, the list and the bases; undefined, after one printed line for each problem, when something is wrong. */
function ready(dir: string, out: (line: string) => void): Ready | undefined {
  let settings: PlantedSettings;
  try {
    settings = plantedSettings(dir);
  } catch (e) {
    if (!(e instanceof RunError)) throw e;
    out(e.message);
    return undefined;
  }
  const { problems, ...inputs } = readInputs(dir, settings);
  for (const p of problems) out(p);
  return problems.length > 0 ? undefined : { settings, ...inputs };
}

/** The measure with the stop signals of the program (or the signal of a test). */
async function started(r: Ready, io: PlantedIo, out: (line: string) => void): Promise<number> {
  const signals = io.signal === undefined ? abortOnSignals() : undefined;
  try {
    return await measure({ realDir: io.projectDir ?? process.cwd(), ...r, out, signal: io.signal ?? signals?.signal, now: io.now, env: io.env });
  } finally {
    signals?.dispose();
  }
}

export async function plantedCommand(options: PlantedOptions, io: PlantedIo = {}): Promise<number> {
  const out = outOf(io);
  const r = ready(io.projectDir ?? process.cwd(), out);
  if (r === undefined) return 1;
  const estimate = estimateOf(r.entries.length, r.bases.size);
  out(estimateLine(estimate, r.settings));
  if (estimate.usd > r.settings.maxUsd) {
    out(`refused: the estimate $${estimate.usd.toFixed(2)} is above planted.maxUsd $${r.settings.maxUsd}`);
    return 1;
  }
  return (await approved(options, io, out)) ? started(r, io, out) : 1;
}
