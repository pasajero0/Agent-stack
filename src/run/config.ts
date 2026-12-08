import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_STAGE_PATTERN, driverTargetDefaults } from "../claude/gates.js";
import { RunError } from "./errors.js";
import type { Fuse, RunConfig } from "./types-modules.js";
import { commandName } from "./engine/command.js";
import { DEFAULT_SPEC_FLOW, isSpecFlow, specFlowNames, type SpecFlow } from "./spec-flow.js";
import { checkRouting, type Routing } from "./routing.js";
import { isRecord } from "../utils/is-record.js";

const DEFAULTS = {
  maxTurns: 60,
  stepTimeoutMin: 30,
  checkTimeoutMin: 15,
  checkSilentMin: 0,
  quietTimeoutMin: 5,
  smallReviewLines: 120,
  attempts: 2,
  loadWarn: 20,
  maxLoad: 40,
  loadResume: 20,
  awakeAtGateMin: 20,
  baseBranch: "main",
  specsDir: "docs/specs",
  adrDir: "docs/adr",
};

/** A fresh `{calls: 40}` each time: callers copy the fuse into a run file and may raise it there. */
const defaultFuse = (): Fuse => ({ calls: 40 });

type Obj = Record<string, unknown>;

const isPositive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const isPositiveInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

/** `{calls: n}` (integer n > 0), `{usd: n}` (n > 0) or `"off"`; null for anything else. Shared with the run file. */
export function parseFuse(v: unknown): Fuse | null {
  if (v === "off") return "off";
  if (!isRecord(v)) return null;
  const keys = Object.keys(v);
  if (keys.length !== 1) return null;
  if (keys[0] === "calls" && isPositiveInt(v.calls)) return { calls: v.calls };
  if (keys[0] === "usd" && isPositive(v.usd)) return { usd: v.usd };
  return null;
}

function fuse(o: Obj): Fuse {
  if (o.fuse === undefined) return defaultFuse();
  const f = parseFuse(o.fuse);
  if (f) return f;
  throw new RunError(
    `gates.json run.fuse must be {"calls": n} (whole n > 0), {"usd": n} (n > 0) or "off"; got ${JSON.stringify(o.fuse)}. Fix .claude/gates.json.`,
    1
  );
}

/** `{paths: string[], maxLines: n}` (integer n > 0) with no other key; null for anything else. */
function parseReviewSkip(v: unknown): RunConfig["reviewSkip"] {
  if (!isRecord(v)) return null;
  const keys = Object.keys(v).sort();
  if (keys.length !== 2 || keys[0] !== "maxLines" || keys[1] !== "paths") return null;
  const { paths, maxLines } = v;
  if (!Array.isArray(paths) || !paths.every((x): x is string => typeof x === "string")) return null;
  if (!isPositiveInt(maxLines)) return null;
  return { paths, maxLines };
}

/** `run.reviewSkip` (cycle1 AC-10): absent is null; anything but the exact object refuses the run. */
function reviewSkip(o: Obj, key: string): RunConfig["reviewSkip"] {
  const v = o[key];
  if (v === undefined) return null;
  const r = parseReviewSkip(v);
  if (r) return r;
  throw new RunError(
    `gates.json run.${key} must be {"paths": [strings], "maxLines": n} (whole n > 0) and no other key; got ${JSON.stringify(v)}. Fix .claude/gates.json.`,
    1
  );
}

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

/**
 * A number of minutes where 0 has its own meaning: `run.awakeAtGateMin` (0: 12 hours at most) and
 * `run.checkSilentMin` (0: no silence limit).
 */
function minutesOrZero(o: Obj, key: "awakeAtGateMin" | "checkSilentMin"): number {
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

/** `run.smallReviewLines` (ADR 0015 D4). A gates.json with only the old key keeps its value; `update` moves it. */
function smallReviewLines(run: Obj): number {
  const onlyOld = run["smallReviewLines"] === undefined && run["quickReviewLines"] !== undefined;
  return positiveInt(run, onlyOld ? "quickReviewLines" : "smallReviewLines", DEFAULTS.smallReviewLines);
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

/** An optional object key: undefined (and, for `run`, null) means "use the defaults". */
function obj(o: Obj, key: string, allowNull: boolean): Obj {
  const v = o[key];
  if (v === undefined || (allowNull && v === null)) return {};
  if (!isRecord(v)) throw new RunError(`gates.json ${key} must be an object; got ${JSON.stringify(v)}.`, 1);
  return v;
}

/** `gates.json → specFlow` (AC-83): missing is `merge`; any other name refuses the run. */
function specFlow(o: Obj): SpecFlow {
  const v = o["specFlow"];
  if (v === undefined) return DEFAULT_SPEC_FLOW;
  if (isSpecFlow(v)) return v;
  throw new RunError(`gates.json specFlow must be ${specFlowNames()}; got ${JSON.stringify(v)}. Fix .claude/gates.json.`, 1);
}

/** A repo-relative directory as the driver compares paths: no leading `./`, no trailing `/`. */
const dirPath = (p: string): string => p.replace(/^(\.\/)+/, "").replace(/\/+$/, "");

/** Reads `.claude/gates.json` and fills the `run` defaults. An invalid value is a `RunError` (exit 1). */
export function loadRunConfig(projectDir: string): RunConfig {
  const path = join(projectDir, ".claude", "gates.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    throw new RunError(`Cannot read ${path}: ${why}. Run \`${commandName()} generate\` or fix the file.`, 1);
  }
  if (!isRecord(parsed)) throw new RunError(`${path} must contain a JSON object.`, 1);

  const run = obj(parsed, "run", true);
  const cmds = obj(parsed, "commands", false);

  // The checks above and in `rest` stop at their first error; routing is checked once they pass (effort1 AC-12).
  const rest = {
    maxTurns: positiveInt(run, "maxTurns", DEFAULTS.maxTurns),
    fuse: fuse(run),
    stepTimeoutMin: positive(run, "stepTimeoutMin", DEFAULTS.stepTimeoutMin),
    checkTimeoutMin: positive(run, "checkTimeoutMin", DEFAULTS.checkTimeoutMin),
    checkSilentMin: minutesOrZero(run, "checkSilentMin"),
    quietTimeoutMin: positive(run, "quietTimeoutMin", DEFAULTS.quietTimeoutMin),
    smallReviewLines: smallReviewLines(run),
    attempts: positiveInt(run, "attempts", DEFAULTS.attempts),
    reviewSkip: reviewSkip(run, "reviewSkip"),
    // Q1 load guard: the 1-minute load average above which the driver warns, waits (the load pause) and goes on again.
    ...loadLevels(run),
    awakeAtGateMin: minutesOrZero(run, "awakeAtGateMin"),
    commands: {
      test: str(cmds, "test", "", "commands.test"),
      lint: str(cmds, "lint", "", "commands.lint"),
      // Optional: left out when absent or empty, so a config without it reads as before.
      ...(str(cmds, "testFile", "", "commands.testFile").trim() ? { testFile: str(cmds, "testFile", "", "commands.testFile").trim() } : {}),
      ...(str(cmds, "related", "", "commands.related").trim() ? { related: str(cmds, "related", "", "commands.related").trim() } : {}),
    },
    lintMatch: strings(parsed, "lintMatch"),
    testGlobs: strings(parsed, "testGlobs"),
    specsDir: dirPath(str(parsed, "specsDir", DEFAULTS.specsDir)),
    adrDir: dirPath(str(parsed, "adrDir", DEFAULTS.adrDir)),
    baseBranch: str(parsed, "baseBranch", DEFAULTS.baseBranch),
    specFlow: specFlow(parsed),
    stagePattern: str(parsed, "stagePattern", DEFAULT_STAGE_PATTERN),
    // The same default as .claude/bin/trace: docs/GLOSSARY.md unless gates.json names one ("" for none).
    glossary: dirPath(str(parsed, "glossary", "docs/GLOSSARY.md")),
  };
  return { ...rest, routing: routing(parsed) };
}

/** `gates.json → routing` (effort1 AC-1, AC-12): every problem line, then the fix line, as one RunError. */
function routing(o: Obj): Routing {
  const v = o["routing"];
  const problems = checkRouting(v, commandName());
  if (problems.length > 0) throw new RunError([...problems, "Fix .claude/gates.json, then run again."].join("\n"), 1);
  // checkRouting found no problem: v has exactly the 9 cells, retry and risky, each a route string.
  return v as Routing;
}

/** `gates.json → specFlow` alone, for the check before every step (AC-84); a bad file or value is a RunError. */
export function readSpecFlow(projectDir: string): SpecFlow {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(projectDir, ".claude", "gates.json"), "utf8"));
  } catch (e) {
    throw new RunError(`Cannot read .claude/gates.json: ${e instanceof Error ? e.message : String(e)}.`, 1);
  }
  return specFlow(isRecord(parsed) ? parsed : {});
}

export type DriverTargets = ReturnType<typeof driverTargetDefaults>;

/** The valid range of each target: shares 0..1, attempts >= 1, cost >= 0, work minutes > 0. */
const TARGET_RANGE: Record<keyof DriverTargets, (n: number) => boolean> = {
  firstPass: (n) => n >= 0 && n <= 1,
  finished: (n) => n >= 0 && n <= 1,
  noStop: (n) => n >= 0 && n <= 1,
  attemptsPerTask: (n) => n >= 1,
  costPerTask: (n) => n >= 0,
  workMinPerTaskS: (n) => n > 0,
  workMinPerTaskM: (n) => n > 0,
  workMinPerTaskL: (n) => n > 0,
};

/**
 * `gates.json → driverTargets` (slo1 AC-3, AC-10): each field apart; a bad one is the default with a warning.
 * It never refuses; a missing or unreadable file, a missing key or field give the defaults with no warning.
 */
export function readDriverTargets(projectDir: string): { targets: DriverTargets; warnings: string[] } {
  const targets = driverTargetDefaults();
  const warnings: string[] = [];
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(readFileSync(join(projectDir, ".claude", "gates.json"), "utf8"));
  } catch {
    return { targets, warnings };
  }
  const v = isRecord(parsed) ? parsed["driverTargets"] : undefined;
  if (v === undefined) return { targets, warnings };
  if (!isRecord(v)) return { targets, warnings: ["gates.json → driverTargets is not an object; using the defaults"] };
  for (const key of Object.keys(TARGET_RANGE) as (keyof DriverTargets)[]) {
    const x = v[key];
    if (x === undefined) continue;
    if (typeof x === "number" && Number.isFinite(x) && TARGET_RANGE[key](x)) targets[key] = x;
    else warnings.push(`gates.json → driverTargets.${key} ${JSON.stringify(x)} is not valid; using ${targets[key]}`);
  }
  return { targets, warnings };
}

/** A language code (AC-76): `en`, `ru`, `pt-BR`, `es-419`. */
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z]{2}|-[0-9]{3})?$/;

export interface Language {
  chat: string;
  terms: string;
}

/**
 * `gates.json → language` for the operator chat (AC-76): both default to `en`; a bad value is `en` with a
 * warning. It never refuses, so `--status --json` always answers.
 */
export function readLanguage(projectDir: string): { language: Language; warnings: string[] } {
  const warnings: string[] = [];
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(readFileSync(join(projectDir, ".claude", "gates.json"), "utf8"));
  } catch {
    return { language: { chat: "en", terms: "en" }, warnings };
  }
  const v = isRecord(parsed) ? parsed["language"] : undefined;
  if (v === undefined) return { language: { chat: "en", terms: "en" }, warnings };
  if (!isRecord(v)) return { language: { chat: "en", terms: "en" }, warnings: ["gates.json → language is not an object; using en"] };
  const pick = (key: "chat" | "terms"): string => {
    const x = v[key];
    if (x === undefined) return "en";
    if (typeof x === "string" && LANGUAGE.test(x)) return x;
    warnings.push(`gates.json → language.${key} ${JSON.stringify(x)} is not a language code; using en`);
    return "en";
  };
  return { language: { chat: pick("chat"), terms: pick("terms") }, warnings };
}
