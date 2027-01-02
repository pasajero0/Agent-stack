/**
 * The wall: the OS sandbox of the tool `srt` around one role call or one check command (spec wall1).
 * This file checks `run.wall`, writes the wall files and makes the environments. It starts no process.
 */
import { accessSync, constants, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { readGatesRaw } from "../../shared/gates-raw.js";
import { RunError } from "../../shared/errors.js";
import { isRecord } from "../../utils/is-record.js";
import { readTokenFile } from "./outer-sandbox.js";

// The four folders of the work folder that a wall process may not write.
export const CLAUDE_DIR = ".claude";
const CLOSED_DIRS = [".git", CLAUDE_DIR, ".agents", ".husky"];

/** The limit of the wall proof, in ms. */
export const PROOF_LIMIT_MS = 30_000;
const ANTHROPIC_HOST = "api.anthropic.com";
const ALWAYS_CLEANED = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"];
const SECRET_PARTS = ["TOKEN", "SECRET", "PASSWORD", "PASSWD", "API_KEY", "ACCESS_KEY", "PRIVATE_KEY", "CREDENTIAL"];

type Env = Readonly<Record<string, string | undefined>>;

/** The test seam and the settings of the wall. Defaults: the real home, platform, temp folder and environment. */
export interface WallIo {
  /** The secret folders, as `~/...` paths (`SECRET_FOLDERS` of the installer; the command gives them). */
  secretFolders: readonly string[];
  home?: string;
  platform?: NodeJS.Platform;
  tmpRoot?: string;
  env?: Env;
  /** The limit of the wall proof in ms; default `PROOF_LIMIT_MS`. */
  proofMs?: number;
}

/** `run.wall` checked: `{}` when off, `{ wall }` when set. A value that is no string or holds a space is a `RunError`. */
export function wallTool(value: unknown): { wall?: string } {
  if (value === "") return {};
  if (typeof value !== "string" || /\s/.test(value)) {
    throw new RunError(
      `gates.json run.wall must be "", a command name with no "/" or a path with "/", and hold no space; got ${JSON.stringify(value)}. Fix .claude/gates.json.`,
      1
    );
  }
  return { wall: value };
}

/** True for a variable name that may hold a secret: a secret word anywhere, or `AUTH` as a whole part between `_`. */
function isSecretName(name: string): boolean {
  const upper = name.toUpperCase();
  return SECRET_PARTS.some((p) => upper.includes(p)) || upper.split("_").includes("AUTH");
}

/** A wall: the paths and the login of one run, and the functions that make the wall files and the environments. */
export interface Wall {
  /** The tool as an absolute path. */
  tool: string;
  /** The value of `run.wall` as written. */
  setting: string;
  tmp: string;
  configDir: string;
  login: string;
  env: Env;
  roleFile(dir: string): string;
  checkFile(dir: string): string;
  /** Writes both wall files of a temp copy; gives the "no wall file" line, or null. */
  addFolder(dir: string): string | null;
  dropFolder(dir: string): void;
  close(): void;
}

type OpenResult = { ok: true; wall: Wall } | { ok: false; line: string };
type OpenArgs = { projectDir: string; runId: string; runsDir: string; setting: string; io: WallIo };
type Pair = { role: string; check: string };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const noFile = (path: string, e: unknown): string => `wall: no wall file: ${path}: ${message(e)}`;

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** A name with no `/` is searched in `PATH`; a value with `/` is a path, relative to the project or absolute. No process starts. */
function findTool(setting: string, projectDir: string, env: Env): string | null {
  if (setting.includes("/")) {
    const path = isAbsolute(setting) ? setting : resolve(projectDir, setting);
    return isExecutable(path) ? path : null;
  }
  for (const d of (env.PATH ?? "").split(":")) {
    if (d !== "" && isExecutable(join(d, setting))) return join(d, setting);
  }
  return null;
}

function cleaned(env: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && !ALWAYS_CLEANED.includes(k) && !isSecretName(k)) out[k] = v;
  }
  return out;
}

/** The environment of a check: the runner's, cleaned, then `extra` (cleaned), then `TMPDIR` = the wall temp folder. */
export function checkEnv(wall: Wall, extra: Env = {}): Record<string, string> {
  return { ...cleaned(wall.env), ...cleaned(extra), TMPDIR: wall.tmp };
}

/** The environment of a role call: the check environment, plus its own config folder, its login and its temp folder. */
export function roleEnv(wall: Wall, extra: Env = {}): Record<string, string> {
  return { ...checkEnv(wall, extra), CLAUDE_CONFIG_DIR: wall.configDir, CLAUDE_CODE_OAUTH_TOKEN: wall.login, CLAUDE_CODE_TMPDIR: wall.tmp };
}

/** The argv of a command inside the wall: the tool, its wall file, `--`, then the command. */
export function wallArgv(wall: Wall, file: string, command: readonly string[]): string[] {
  return [wall.tool, "--settings", file, "--", ...command];
}

function gateDomains(projectDir: string): string[] {
  const raw = readGatesRaw(projectDir);
  if (!raw.ok || !isRecord(raw.value) || !isRecord(raw.value.sandbox)) return [];
  const v = raw.value.sandbox.allowedDomains;
  return Array.isArray(v) ? v.filter((d): d is string => typeof d === "string") : [];
}

/** The folders of `runsDir` other than `runId`, at the run start. */
function otherRuns(runsDir: string, runId: string): string[] {
  try {
    return readdirSync(runsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== runId)
      .map((e) => join(runsDir, e.name));
  } catch {
    return [];
  }
}

/** The platform, the tool and the login: the tool and the login, or the one Contract line of the first that fails. */
function prerequisites(a: OpenArgs): { tool: string; login: string; home: string } | string {
  const { io, setting } = a;
  const env = io.env ?? process.env;
  const platform = io.platform ?? process.platform;
  if (platform !== "darwin" && platform !== "linux") return `wall: ${setting} works only on macOS and Linux; this platform is ${platform}.`;
  const tool = findTool(setting, a.projectDir, env);
  if (tool === null) return `wall: ${setting} is not found. Install it in the project, or set run.wall to "" in .claude/gates.json.`;
  const home = io.home ?? homedir();
  const fromEnv = env.CLAUDE_CODE_OAUTH_TOKEN ?? "";
  const login = fromEnv !== "" ? fromEnv : readTokenFile(home);
  if (login === null) return "wall: no login for the wall. Run claude setup-token and save the token to ~/.config/agent-stack/claude-token.";
  return { tool, login, home };
}

/** Makes the wall files of one work folder into `filesDir`; the content follows the Contract table. Throws when `dir` has no `realpath`. */
function writeWallFiles(c: { filesDir: string; tmp: string; configDir: string; denyRead: string[]; domains: string[]; n: number }, dir: string): Pair {
  const work = realpathSync(dir);
  const one = (role: boolean): string => {
    const body = {
      filesystem: {
        allowWrite: role ? [work, c.tmp, c.configDir] : [work, c.tmp],
        denyWrite: CLOSED_DIRS.map((n) => join(work, n)),
        denyRead: role ? c.denyRead : [...c.denyRead, c.configDir],
      },
      network: { allowedDomains: role ? [ANTHROPIC_HOST] : c.domains },
    };
    const file = join(c.filesDir, `${c.n}-${role ? "role" : "check"}.json`);
    writeFileSync(file, JSON.stringify(body, null, 2));
    return file;
  };
  return { role: one(true), check: one(false) };
}

type Real = { project: string; home: string; tmpRoot: string; runsDir: string };

/** `realpath` of the project, the home folder and `tmpRoot`, or the "no wall file" line of the one that fails. A missing `runsDir` stays as given. */
function realPaths(a: OpenArgs, home: string): Real | string {
  const real = (path: string): string | { line: string } => {
    try {
      return realpathSync(path);
    } catch (e) {
      return { line: noFile(path, e) };
    }
  };
  const project = real(a.projectDir);
  if (typeof project !== "string") return project.line;
  const realHome = real(home);
  if (typeof realHome !== "string") return realHome.line;
  const tmpRoot = real(a.io.tmpRoot ?? tmpdir());
  if (typeof tmpRoot !== "string") return tmpRoot.line;
  const runs = real(a.runsDir);
  return { project, home: realHome, tmpRoot, runsDir: typeof runs === "string" ? runs : a.runsDir };
}

/** `denyRead` of both wall files: the secret places, then `~/.claude` and `~/.claude.json`. */
function secretPlaces(a: OpenArgs, real: Real): string[] {
  return [
    ...a.io.secretFolders.map((f) => (f.startsWith("~/") ? join(real.home, f.slice(2)) : f)),
    join(real.home, ".agent-stack"),
    join(real.home, ".config", "agent-stack"),
    ...otherRuns(real.runsDir, a.runId),
    join(real.home, ".claude"),
    join(real.home, ".claude.json"),
  ];
}

/** Removes each path; an error is dropped, so the caller never sees a throw. */
function removeQuietly(paths: readonly string[]): void {
  for (const p of paths) {
    try {
      rmSync(p, { recursive: true, force: true });
    } catch {
      // never throws: close removes what is left
    }
  }
}

type Temps = { tmp: string; configDir: string; filesDir: string; undo: () => void };

/** The wall temp folder, the own config folder and the folder of the wall files, under `tmpRoot`; or the "no wall file" line. `undo` never throws. */
function makeTemps(tmpRoot: string): Temps | string {
  const made: string[] = [];
  const undo = (): void => removeQuietly(made);
  const make = (prefix: string): string => {
    const d = mkdtempSync(join(tmpRoot, prefix));
    made.push(d);
    return d;
  };
  try {
    return { tmp: make("agent-stack-wall-tmp-"), configDir: make("agent-stack-wall-config-"), filesDir: make("agent-stack-wall-"), undo };
  } catch (e) {
    undo();
    return noFile(tmpRoot, e);
  }
}

/**
 * Opens the wall of one run. Order: the platform, the tool, the login, `realpath` of the project, the home
 * folder and `tmpRoot`, the temp folders, the wall files. The first failure gives its one Contract line.
 * Every path in a wall file is a real path, so the made temp folders sit under the real `tmpRoot`.
 */
export function openWall(a: OpenArgs): OpenResult {
  const pre = prerequisites(a);
  if (typeof pre === "string") return { ok: false, line: pre };
  const real = realPaths(a, pre.home);
  if (typeof real === "string") return { ok: false, line: real };
  const temps = makeTemps(real.tmpRoot);
  if (typeof temps === "string") return { ok: false, line: temps };
  const { tmp, configDir, filesDir, undo } = temps;
  const base = { filesDir, tmp, configDir, denyRead: secretPlaces(a, real), domains: gateDomains(real.project) };
  const files = new Map<string, Pair>();
  let count = 0;
  const add = (dir: string): void => {
    count += 1;
    files.set(dir, writeWallFiles({ ...base, n: count }, dir));
  };
  try {
    add(a.projectDir);
  } catch (e) {
    undo();
    return { ok: false, line: noFile(a.projectDir, e) };
  }
  const fileOf = (dir: string): Pair => {
    const f = files.get(dir);
    if (f === undefined) throw new Error(`no wall file was written for ${dir}`);
    return f;
  };
  const wall: Wall = {
    tool: pre.tool,
    setting: a.setting,
    tmp,
    configDir,
    login: pre.login,
    env: a.io.env ?? process.env,
    roleFile: (dir) => fileOf(dir).role,
    checkFile: (dir) => fileOf(dir).check,
    addFolder: (dir) => {
      try {
        add(dir);
        return null;
      } catch (e) {
        return noFile(dir, e);
      }
    },
    dropFolder: (dir) => {
      const f = files.get(dir);
      files.delete(dir);
      if (f !== undefined) removeQuietly([f.role, f.check]);
    },
    close: () => {
      files.clear();
      undo();
    },
  };
  return { ok: true, wall };
}
