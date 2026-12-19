/**
 * What a run of the runner does for the machine: it does not sleep (keep awake), no process of the run lives after it
 * (cleanup), and an overloaded machine is not loaded more (load wait). The tools are those of the old driver
 * (`src/run/adapters/`). Every io comes in through `Deps` with a real default, so a test passes a fake.
 * Each job has its own switch, and a switch does one job only: `AGENT_STACK_KEEP_AWAKE=0` (keep awake),
 * `AGENT_STACK_SWEEP=0` (cleanup), `AGENT_STACK_LOAD_WAIT=0` (load wait). A job that is switched off is one warning
 * in the answer that names its switch.
 *
 * What the mark of the run cannot reach: a process started with `env -i`, through `sudo`, by launchd or by docker has no
 * `AGENT_STACK_OWNER`; cleanup does not find it. On macOS a process that changed its title after its marked parent died is
 * not found either, because the runner has no 2-second watch of the process list (the old driver has one).
 * `caffeinate -s` holds the machine awake only on AC power.
 * On macOS `ps -E` hides the environment of Apple-signed programs (/bin/sleep, /bin/sh, tail): such a process is found only
 * through a marked parent that is still alive, and an orphan of it is not found (defect 193); the 2-second process watch of the
 * old driver is deferred together with the container idea.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { keepAwake, type Spawner } from "../run/adapters/process/keep-awake.js";
import { cleanup, markCheckOnce, ownerValue, realProcesses, type CleanupWhen, type ProcessIo } from "../run/adapters/process/leftovers.js";
import { ownSet } from "../run/adapters/process/process-watch.js";
import { loadText, realLoad, type LoadIo } from "../run/adapters/load/load-source.js";
import type { Deps, Run } from "../runner/types.js";

const KEEP_AWAKE = "AGENT_STACK_KEEP_AWAKE";
const SWEEP = "AGENT_STACK_SWEEP";
const LOAD_WAIT = "AGENT_STACK_LOAD_WAIT";

/** The switch `name` is `0`: the job is off. A test gives `deps.env`; else the environment of the program. */
const switchedOff = (deps: Deps, name: string): boolean => (deps.env ?? process.env)[name] === "0";

/** The one token of this run in a mark: `<run id>:<pid of the program>`. Cleanup looks for it. */
const ownToken =(runId: string): string => `${runId}:${process.pid}`;

/** The value of AGENT_STACK_OWNER of the run `runId`: the role calls and the commands of the steps carry it. */
export const ownerMark = (runId: string): string => ownerValue(process.env["AGENT_STACK_OWNER"], runId, process.pid);

const realSpawn: Spawner = (cmd, args) => spawn(cmd, args, { stdio: "ignore" });

/** The spawner that also says when the tool stops with an error: then the machine may sleep (Linux `systemd-inhibit` can be refused). */
function watching(spawner: Spawner, note: (line: string) => void): Spawner {
  return (cmd, args) => {
    const child: ChildProcess = spawner(cmd, args);
    child.on("exit", (code) => {
      if (code !== null && code !== 0) note(`keep awake: ${cmd} stopped with exit code ${code}; the machine may sleep during the run`);
    });
    return child;
  };
}

export interface AwakeTools {
  spawner?: Spawner;
  platform?: NodeJS.Platform;
}

/** The tool that keeps the machine awake while the run works; the stop function ends it. */
export function startAwake(deps: Deps, note: (line: string) => void, tools: AwakeTools = {}): () => void {
  if (deps.keepAwake !== undefined) return deps.keepAwake(note);
  if (switchedOff(deps, KEEP_AWAKE)) {
    note(`keep awake: switched off by ${KEEP_AWAKE}=0; the machine may sleep during the run`);
    return () => undefined;
  }
  return keepAwake(note, process.pid, tools.platform ?? process.platform, watching(tools.spawner ?? realSpawn, note));
}

/** The load source of the runner: the real one, read every 15 s while the run waits; the hold time is that of the old guard. */
function lineLoad(): LoadIo {
  return { ...realLoad(), pollMs: 15_000 };
}

const MAX_NAMES = 5;

/** The warning of a cleanup that killed something. */
function killedText(names: string[], failed: number): string {
  const shown = names.slice(0, MAX_NAMES).join(", ");
  const more = names.length > MAX_NAMES ? ` and ${names.length - MAX_NAMES} more` : "";
  return `cleanup: killed ${names.length - failed}: ${shown}${more}${failed > 0 ? `; could not kill ${failed}` : ""}`;
}

/** Adds the warning to the run, once. */
function once(run: Run, text: string): void {
  if (!run.warnings.includes(text)) run.warnings.push(text);
}

/** The process list to use, or the reason there is none (the cleanup switch is off). */
function processIo(deps: Deps): ProcessIo | string {
  if (deps.processes !== undefined) return deps.processes;
  return switchedOff(deps, SWEEP) ? `switched off by ${SWEEP}=0` : realProcesses;
}

/** Kills every live process with `token` in its mark, not the program itself. `problem` is why it could not look, else null. */
function killToken(io: ProcessIo, token: string, when: CleanupWhen): { notes: string[]; problem: string | null } {
  try {
    const off = markCheckOnce(io);
    if (off !== null) return { notes: [], problem: off };
    const result = cleanup(io, ownSet(-1, token), when);
    const notes = result.counted.length === 0 ? [] : [killedText(result.counted.map((e) => e.name), result.failed)];
    return { notes, problem: result.error };
  } catch (e) {
    return { notes: [], problem: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Cleanup of the run: kills every live process that carries the mark of this run, and not the program itself. Returns the
 * warning for the step line (none when nothing was killed). A list that cannot be read is one warning for the run.
 */
export function cleanRun(run: Run, deps: Deps, when: CleanupWhen): string[] {
  const io = processIo(deps);
  if (typeof io === "string") {
    once(run, `leftover processes are not cleaned: ${io}`);
    return [];
  }
  const { notes, problem } = killToken(io, ownToken(run.job.task.id), when);
  if (problem !== null) once(run, `leftover processes are not cleaned: ${problem}`);
  run.warnings.push(...notes);
  return notes;
}

/** Cleanup of a dead run whose lock is taken over: its processes carry its token `<run id>:<pid>`. Returns the notes. */
export function cleanDead(deps: Deps, token: string): string[] {
  const io = processIo(deps);
  if (typeof io === "string") return [`leftover processes of the dead run are not cleaned: ${io}`];
  const { notes, problem } = killToken(io, token, "resume");
  return problem === null ? notes : [...notes, `leftover processes of the dead run are not cleaned: ${problem}`];
}

/** What the load asks before a step: go on (with the reading and its notes), stop as blocked, or the run is aborted. */
export type Before = { kind: "go"; load: number | null; warnings: string[] } | { kind: "blocked"; reason: string } | { kind: "aborted" };

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The load source to use, or null when the load wait is switched off (one warning for the run). */
function loadIo(run: Run, deps: Deps): LoadIo | null {
  if (deps.load !== undefined) return deps.load;
  if (!switchedOff(deps, LOAD_WAIT)) return lineLoad();
  once(run, `load is not waited for: switched off by ${LOAD_WAIT}=0`);
  return null;
}

/**
 * One reading of the 1-minute load. Above `loadWarn`: a warning. Above `maxLoad`: cleanup of the run, then the run waits
 * until the load is below `loadResume`, and stops as blocked when the hold time runs out. No load: nothing happens.
 */
export async function beforeStep(run: Run, deps: Deps): Promise<Before> {
  const io = loadIo(run, deps);
  const first = io === null ? null : io.read();
  if (io === null || first === null) return { kind: "go", load: null, warnings: [] };
  const notes: string[] = [];
  let n: number | null = first;
  if (first > run.config.maxLoad) {
    notes.push(...cleanRun(run, deps, "load"));
    const waited = await waitForResume(run, io, first);
    if (waited.kind !== "low") return waited.kind === "aborted" ? waited : { kind: "blocked", reason: waited.reason };
    n = waited.load;
  }
  return { kind: "go", load: n === null ? null : round2(n), warnings: [...notes, ...warnAbove(run, n)] };
}

/** Above `loadWarn`: the warning, also once for the run. */
function warnAbove(run: Run, n: number | null): string[] {
  if (n === null || n <= run.config.loadWarn) return [];
  const text = `load ${loadText(n)} is above run.loadWarn ${run.config.loadWarn}`;
  once(run, text);
  return [text];
}

/** Reads every `pollMs` until the load is below `loadResume` (or gone), for `holdMs` at most. */
async function waitForResume(run: Run, io: LoadIo, from: number): Promise<{ kind: "low"; load: number | null } | { kind: "aborted" } | { kind: "held"; reason: string }> {
  const { maxLoad, loadResume } = run.config;
  let waited = 0;
  let last = from;
  while (waited < io.holdMs) {
    await io.sleep(io.pollMs, run.job.signal);
    if (run.job.signal?.aborted === true) return { kind: "aborted" };
    waited += io.pollMs;
    const n = io.read();
    if (n === null || n < loadResume) return { kind: "low", load: n };
    last = n;
  }
  return { kind: "held", reason: `the machine stays overloaded: load ${loadText(last)} above ${maxLoad} for ${Math.round(waited / 60_000)} min` };
}
