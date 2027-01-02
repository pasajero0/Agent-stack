/** Reads the keys of `.claude/gates.json` that the runner uses, and fills in the defaults. */
import { isAbsolute } from "node:path";
import { readGatesRaw } from "../shared/gates-raw.js";
import { RunError } from "../shared/errors.js";
import { commandName } from "../shared/command.js";
import { isRecord } from "../utils/is-record.js";
import { wallTool } from "../adapters/process/wall.js";

const DEFAULTS = {
  maxTurns: 60,
  stepTimeoutMin: 30,
  checkTimeoutMin: 15,
  checkSilentMin: 0,
  quietTimeoutMin: 5,
  loadWarn: 20,
  maxLoad: 40,
  loadResume: 20,
  baseBranch: "main",
  errorBudget: 4,
  wall: "",
  // the `planted` key; the schema holds the same values (a test compares them)
  bases: ".claude/tmp/planted/bases",
  maxUsd: 40,
  maxMin: 240,
  lineSlack: 3,
  prepare: "",
  // the `hidden` key; the schema holds the same values (a test compares them)
  command: "",
  dir: "tests/hidden",
};

/** The settings of the step `hidden`: `hidden.command` (with `{file}`) and `hidden.dir`. */
export interface HiddenSettings {
  command: string;
  dir: string;
}

/** The settings of `agent-stack planted`: `planted.*` and `commands.related`. */
export interface PlantedSettings {
  bases: string;
  maxUsd: number;
  maxMin: number;
  lineSlack: number;
  prepare: string;
  related: string;
}

/** The gates.json values the runner needs, with the `run` key's defaults filled in. */
export interface RunnerConfig {
  maxTurns: number;
  stepTimeoutMin: number;
  checkTimeoutMin: number;
  /** Minutes a check may print no new line before the runner stops it as hung and ends the step as blocked; 0 is off. */
  checkSilentMin: number;
  /** Minutes a call may print nothing, with no Bash tool open, before the runner stops it. */
  quietTimeoutMin: number;
  /** Above this 1-minute load average the runner prints one warning line. */
  loadWarn: number;
  /** Above this load before a step the runner waits. */
  maxLoad: number;
  /** The wait ends when the load is below this. */
  loadResume: number;
  /** `testFile`: a prefix that runs the test files given after it (e.g. `pnpm vitest run`); the implement role may use it. */
  commands: { test: string; lint: string; testFile?: string; build?: string; /** Commands that write files from the code. */ generate?: string[] };
  lintMatch: string[];
  /** Test files (`gates.json → testGlobs`): their tests are frozen at a task's base. */
  testGlobs: string[];
  baseBranch: string;
  /** `run.operatorAnswers`: the popup forms the operator chat answers itself. Left out when absent or empty. */
  operatorAnswers?: OperatorWord[];
  /** `run.wall`: the wall tool `srt` (a name or a path); left out when "" (off). */
  wall?: string;
}

type OperatorWord = "accept" | "allow-test" | "accept-norm";
/** The words of the list, in this order; the enum of the schema holds the same words (a test compares them). */
const OPERATOR_WORD: Readonly<Record<OperatorWord, true>> = { accept: true, "allow-test": true, "accept-norm": true };
const OPERATOR_WORDS = Object.keys(OPERATOR_WORD) as OperatorWord[]; // the keys of a Record<OperatorWord, …> are OperatorWord

type Obj = Record<string, unknown>;

const isPositive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const isPositiveInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

function positive(o: Obj, key: string, fallback: number): number {
  const v = o[key];
  if (v === undefined) return fallback;
  if (!isPositive(v)) throw new RunError(`gates.json run.${key} must be a number above 0; got ${JSON.stringify(v)}.`, 1);
  return v;
}

/** The three load levels of the load guard; loadResume must be below maxLoad and loadWarn must not be above it. */
function loadLevels(o: Obj): { loadWarn: number; maxLoad: number; loadResume: number } {
  const loadWarn = positive(o, "loadWarn", DEFAULTS.loadWarn);
  const maxLoad = positive(o, "maxLoad", DEFAULTS.maxLoad);
  const loadResume = positive(o, "loadResume", DEFAULTS.loadResume);
  if (loadResume >= maxLoad) {
    throw new RunError(`gates.json run.loadResume (${loadResume}) must be below run.maxLoad (${maxLoad}). Fix .claude/gates.json.`, 1);
  }
  if (loadWarn > maxLoad) {
    throw new RunError(`gates.json run.loadWarn (${loadWarn}) must not be above run.maxLoad (${maxLoad}). Fix .claude/gates.json.`, 1);
  }
  return { loadWarn, maxLoad, loadResume };
}

/** A number of minutes where 0 has its own meaning: `run.checkSilentMin` (0: no silence limit). */
function minutesOrZero(o: Obj, key: "checkSilentMin"): number {
  const v = o[key];
  if (v === undefined) return DEFAULTS[key];
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    throw new RunError(`gates.json run.${key} must be a number of minutes, 0 or above; got ${JSON.stringify(v)}. Fix .claude/gates.json.`, 1);
  }
  return v;
}

function positiveInt(o: Obj, key: string, fallback: number): number {
  const v = o[key];
  if (v === undefined) return fallback;
  if (!isPositiveInt(v)) throw new RunError(`gates.json run.${key} must be a whole number above 0; got ${JSON.stringify(v)}.`, 1);
  return v;
}

/** `name` is the key's path in gates.json, for the message. */
function str(o: Obj, key: string, fallback: string, name: string = key): string {
  const v = o[key];
  if (v === undefined) return fallback;
  if (typeof v !== "string") throw new RunError(`gates.json ${name} must be a string; got ${JSON.stringify(v)}.`, 1);
  return v;
}

function strings(o: Obj, key: string): string[] {
  const v = o[key];
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string")) {
    throw new RunError(`gates.json ${key} must be an array of strings; got ${JSON.stringify(v)}.`, 1);
  }
  return v;
}

/** A list of commands, such as `commands.generate` (run after implement); left out when absent or empty. A bad entry refuses the run. */
function commandList(cmds: Obj, key: "generate"): { generate?: string[] } {
  const v = cmds[key];
  if (v === undefined) return {};
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string")) {
    throw new RunError(`gates.json commands.${key} must be an array of strings; got ${JSON.stringify(v)}. Fix .claude/gates.json.`, 1);
  }
  const list = v.map((c) => c.trim()).filter((c) => c !== "");
  return list.length > 0 ? { [key]: list } : {};
}

/** `run.operatorAnswers`: a list of the three words, left out when absent or empty. Anything else refuses the run. */
function operatorList(o: Obj, key: "operatorAnswers"): { operatorAnswers?: OperatorWord[] } {
  const v = o[key];
  if (v === undefined) return {};
  const ok = Array.isArray(v) && v.every((x): x is OperatorWord => OPERATOR_WORDS.some((w) => w === x));
  if (!ok) {
    throw new RunError(
      `gates.json run.${key} may hold only accept, allow-test and accept-norm; got ${JSON.stringify(v)}. Money and a changed rule file always wait for a human. Fix .claude/gates.json.`,
      1
    );
  }
  const words = OPERATOR_WORDS.filter((w) => v.includes(w));
  return words.length > 0 ? { [key]: words } : {};
}

/** `commands.related` and `commands.full`: a value that is no string is refused; no code takes them from this reader. */
function checkedOnly(cmds: Obj): Record<string, never> {
  str(cmds, "related", "", "commands.related");
  str(cmds, "full", "", "commands.full");
  return {};
}

/** An optional object key: undefined (and, for `run`, null) means "use the defaults". */
function obj(o: Obj, key: string, allowNull: boolean): Obj {
  const v = o[key];
  if (v === undefined || (allowNull && v === null)) return {};
  if (!isRecord(v)) throw new RunError(`gates.json ${key} must be an object; got ${JSON.stringify(v)}.`, 1);
  return v;
}

/** A list of strings under `o[key]`, or none when the value is absent or is not a list of strings. Never throws. */
function lenientStrings(o: Obj, key: "watchedFiles"): string[] {
  const v = o[key];
  return Array.isArray(v) && v.every((x): x is string => typeof x === "string") ? v : [];
}

/**
 * The value under `o[key]`, whatever it is, or undefined when absent. Never throws. The helper exists because the test of the gates
 * schema (`tests/claude/q1-gates-schema.test.ts`, Q1 AC-4) finds a read of a key by a call form: the object, a comma, then the key name in quotes, all in
 * round brackets. A direct read by square brackets on the object would not be found.
 */
function lenientValue(o: Obj, key: "errorBudget"): unknown {
  return o[key];
}

/**
 * `run.watchedFiles`: the files a project names for the watch of the rule files (for example the baseline of a ratchet check), as
 * paths relative to the project root. A missing key, a value that is not a list of strings, or a gates.json that cannot be read gives
 * none, and no error. An entry that is empty, absolute, or that leaves the project with `..` is left out.
 */
export function watchedFiles(projectDir: string): string[] {
  const raw = readGatesRaw(projectDir);
  if (!raw.ok || !isRecord(raw.value)) return [];
  const run = raw.value["run"];
  if (!isRecord(run)) return [];
  return lenientStrings(run, "watchedFiles").filter((p) => p !== "" && !isAbsolute(p) && !p.startsWith("\\") && !p.split(/[\\/]/).includes(".."));
}

/**
 * `run.errorBudget`: the target of the error budget of `agent-stack stats`, and a warning when the value is bad (then the target is the
 * default). A missing or unreadable gates.json, a `run` that is no object, or no key gives the default and no warning. Never throws, and
 * reads no other key.
 */
export function errorBudget(projectDir: string): { target: number; warning?: string } {
  const raw = readGatesRaw(projectDir);
  if (!raw.ok || !isRecord(raw.value)) return { target: DEFAULTS.errorBudget };
  const run = raw.value["run"];
  if (!isRecord(run)) return { target: DEFAULTS.errorBudget };
  const v = lenientValue(run, "errorBudget");
  if (v === undefined) return { target: DEFAULTS.errorBudget };
  if (typeof v === "number" && Number.isInteger(v) && v >= 0) return { target: v };
  return {
    target: DEFAULTS.errorBudget,
    warning: `warning: gates.json run.errorBudget must be a whole number of 0 or more; got ${JSON.stringify(v)}; the target is ${DEFAULTS.errorBudget}`,
  };
}

/** The whole of `.claude/gates.json` as an object. A file that cannot be read, or is no object, is a `RunError` (exit 1). */
function gatesObject(projectDir: string): Obj {
  const raw = readGatesRaw(projectDir);
  if (!raw.ok) throw new RunError(`Cannot read ${raw.path}: ${raw.why}. Run \`${commandName()} generate\` or fix the file.`, 1);
  if (!isRecord(raw.value)) throw new RunError(`${raw.path} must contain a JSON object.`, 1);
  return raw.value;
}

/** A number of `planted.<key>`: above 0, or (with `whole`) a whole number of 0 or more. */
function plantedNumber(o: Obj, key: "maxUsd" | "maxMin" | "lineSlack"): number {
  const v = o[key];
  if (v === undefined) return DEFAULTS[key];
  const whole = key === "lineSlack";
  if (typeof v === "number" && (whole ? Number.isInteger(v) && v >= 0 : isPositive(v))) return v;
  const need = whole ? "a whole number of 0 or more" : "a number above 0";
  throw new RunError(`gates.json planted.${key} must be ${need}; got ${JSON.stringify(v)}. Fix .claude/gates.json.`, 1);
}

/** Reads the `planted` key of `.claude/gates.json` and `commands.related`, and fills the defaults. A bad value is a `RunError` (exit 1). */
export function plantedSettings(projectDir: string): PlantedSettings {
  const parsed = gatesObject(projectDir);
  const planted = obj(parsed, "planted", false);
  const cmds = obj(parsed, "commands", false);
  return {
    bases: str(planted, "bases", DEFAULTS.bases, "planted.bases"),
    maxUsd: plantedNumber(planted, "maxUsd"),
    maxMin: plantedNumber(planted, "maxMin"),
    lineSlack: plantedNumber(planted, "lineSlack"),
    prepare: str(planted, "prepare", DEFAULTS.prepare, "planted.prepare"),
    related: str(cmds, "related", "", "commands.related"),
  };
}

/** Reads the `hidden` key of `.claude/gates.json` and fills the defaults. A value that is no string is a `RunError` (exit 1). */
export function hiddenSettings(projectDir: string): HiddenSettings {
  const parsed = gatesObject(projectDir);
  const hidden = obj(parsed, "hidden", false);
  return {
    command: str(hidden, "command", DEFAULTS.command, "hidden.command"),
    dir: str(hidden, "dir", DEFAULTS.dir, "hidden.dir"),
  };
}

/** Reads `.claude/gates.json` and fills the `run` defaults. An invalid value is a `RunError` (exit 1). */
export function loadRunnerConfig(projectDir: string): RunnerConfig {
  const parsed = gatesObject(projectDir);

  const run = obj(parsed, "run", true);
  const cmds = obj(parsed, "commands", false);

  return {
    maxTurns: positiveInt(run, "maxTurns", DEFAULTS.maxTurns),
    stepTimeoutMin: positive(run, "stepTimeoutMin", DEFAULTS.stepTimeoutMin),
    checkTimeoutMin: positive(run, "checkTimeoutMin", DEFAULTS.checkTimeoutMin),
    checkSilentMin: minutesOrZero(run, "checkSilentMin"),
    quietTimeoutMin: positive(run, "quietTimeoutMin", DEFAULTS.quietTimeoutMin),
    ...loadLevels(run),
    commands: {
      test: str(cmds, "test", "", "commands.test"),
      lint: str(cmds, "lint", "", "commands.lint"),
      // Optional: left out when absent or empty, so a config without it reads as before.
      ...(str(cmds, "testFile", "", "commands.testFile").trim() ? { testFile: str(cmds, "testFile", "", "commands.testFile").trim() } : {}),
      ...(str(cmds, "build", "", "commands.build").trim() ? { build: str(cmds, "build", "", "commands.build").trim() } : {}),
      ...checkedOnly(cmds),
      ...commandList(cmds, "generate"),
    },
    lintMatch: strings(parsed, "lintMatch"),
    testGlobs: strings(parsed, "testGlobs"),
    baseBranch: str(parsed, "baseBranch", DEFAULTS.baseBranch),
    ...operatorList(run, "operatorAnswers"),
    ...wallTool(str(run, "wall", DEFAULTS.wall, "run.wall")),
  };
}
