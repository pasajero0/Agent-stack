// The checks before any try (AC-1, AC-8, AC-9, AC-22): the flags, the picked eval tasks, their task.json and
// the process list.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";
import { DEFAULT_K, ID_PATTERN, refuse } from "./common.mjs";
import { runnerProblems } from "./runner.mjs";

const VALUE_FLAGS = new Set(["--k", "--task", "--tasks-dir", "--out", "--timeout-min"]);
const BOOL_FLAGS = new Set(["--yes", "--keep", "--runner"]);

export function parseArgs(argv) {
  const o = { k: DEFAULT_K, tasks: [], tasksDir: null, out: null, timeoutMin: null, yes: false, keep: false, runner: false };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (BOOL_FLAGS.has(flag)) {
      o[flag.slice(2)] = true;
      continue;
    }
    if (!VALUE_FLAGS.has(flag)) refuse(`unknown flag: ${flag}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) refuse(`${flag} needs a value`);
    i++;
    if (flag === "--k") {
      if (!/^[0-9]+$/.test(value) || Number(value) < 1 || Number(value) > 20) {
        refuse(`--k must be an integer from 1 to 20, got: ${value}`);
      }
      o.k = Number(value);
    } else if (flag === "--timeout-min") {
      const n = Number(value);
      if (value.trim() === "" || !Number.isFinite(n) || n <= 0) refuse(`--timeout-min must be a number > 0, got: ${value}`);
      o.timeoutMin = n;
    } else if (flag === "--task") {
      if (!ID_PATTERN.test(value)) refuse(`--task value is not a valid task id: ${value}`);
      if (!o.tasks.includes(value)) o.tasks.push(value);
    } else if (flag === "--tasks-dir") {
      o.tasksDir = resolve(value);
    } else if (flag === "--out") {
      o.out = resolve(value);
    }
  }
  return o;
}

const EXPECT_REASONS = ["attempts", "blocked", "review-loop", "fuse", "decision", "test-conflict", "tests-changed", "refused-command"];
const KNOWN_KEYS = ["mode", "description", "fixture", "check", "expect", "answers", "cell", "runner"];
const CELLS = ["S·low", "S·medium", "S·high", "M·low", "M·medium", "M·high", "L·low", "L·medium", "L·high"];

const isText = (v) => typeof v === "string" && v.trim() !== "";

/** True when `dir` holds no symlink at any depth (the dir itself is checked by the caller). */
function hasNoSymlink(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) return false;
    if (entry.isDirectory() && !hasNoSymlink(join(dir, entry.name))) return false;
  }
  return true;
}

function fixtureOk(taskDir, fixture) {
  if (!isText(fixture) || isAbsolute(fixture)) return false;
  const parts = fixture.split(/[\\/]/);
  if (parts.includes("..") || parts.every((p) => p === "" || p === ".")) return false;
  try {
    const path = join(taskDir, fixture);
    if (lstatSync(path).isSymbolicLink()) return false;
    const real = realpathSync(path);
    const root = realpathSync(taskDir);
    if (!statSync(real).isDirectory() || !real.startsWith(root + sep)) return false;
    return hasNoSymlink(real);
  } catch {
    return false;
  }
}

/** Every problem of one task.json, as lines. */
function validateTask(id, taskDir, runner) {
  const at = `${id}/task.json`;
  let data;
  try {
    data = JSON.parse(readFileSync(join(taskDir, "task.json"), "utf8"));
  } catch {
    return [`${at}: not JSON`];
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) return [`${at}: not an object`];
  const problems = [];
  const rules = {
    mode: [(v) => v === "task", 'mode: must be "task"'],
    description: [(v) => isText(v) && !v.trim().startsWith("-") && !v.startsWith("-"), "description: must be a text that does not start with -"],
    fixture: [(v) => fixtureOk(taskDir, v), `fixture: must be a folder inside ${id}/ with no symlinks`],
    check: [isText, "check: must be a command"],
    expect: [
      (v) =>
        typeof v === "string" &&
        (["finished", "cancelled", "gate:accept"].includes(v) ||
          (v.startsWith("gate:limit ") && EXPECT_REASONS.includes(v.slice("gate:limit ".length)))),
      "expect: must be finished, cancelled, gate:accept or gate:limit <reason>",
    ],
  };
  for (const field of Object.keys(rules)) {
    if (!Object.hasOwn(data, field)) problems.push(`${at}: ${field}: missing`);
    else if (!rules[field][0](data[field])) problems.push(`${at}: ${rules[field][1]}`);
  }
  if (Object.hasOwn(data, "answers") && !(Array.isArray(data.answers) && data.answers.every((a) => typeof a === "string"))) {
    problems.push(`${at}: answers: must be a list of texts`);
  }
  if (Object.hasOwn(data, "cell") && !CELLS.includes(data.cell)) problems.push(`${at}: cell: must be one of ${CELLS.join(", ")}`);
  problems.push(...runnerProblems(at, data.runner, runner));
  for (const key of Object.keys(data)) {
    if (!KNOWN_KEYS.includes(key)) problems.push(`${at}: unknown key ${key.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?")}`);
  }
  return problems;
}

/**
 * Picks the eval tasks: folders holding a task.json (or only the `ids`), sorted by id. Never exits: `problems` names
 * the folder when no task is picked, else it is empty.
 */
export function pickTasks(tasksDir, ids) {
  const picked = [];
  let folders = [];
  try {
    folders = readdirSync(tasksDir, { withFileTypes: true });
  } catch {
    folders = [];
  }
  if (ids.length > 0) {
    picked.push(...ids);
  } else {
    for (const f of folders) {
      if (f.isDirectory() && existsSync(join(tasksDir, f.name, "task.json"))) picked.push(f.name);
    }
  }
  picked.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { picked, problems: picked.length === 0 ? [`no eval tasks in ${tasksDir}`] : [] };
}

const PS_ARGS = ["-A", "-ww", "-E", "-o", "pid=,ppid=,pgid=,state=,etime=,lstart=,command="];
const NOT_VISIBLE = "the driver's child is not visible in the process list";

/** `ps` shows the child `pid` of this process: null, else the reason. */
function psReason(ps, pid) {
  const r = spawnSync(ps, PS_ARGS, {
    encoding: "utf8",
    timeout: 10_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, LC_ALL: "C" },
  });
  if (r.error?.code === "ENOENT") return "ps not found";
  if (r.error || r.status !== 0) {
    const line = (r.stderr ?? "").split("\n")[0].trim().slice(0, 120);
    return `ps failed: ${line || r.error?.code || `exit ${r.status}`}`;
  }
  const seen = r.stdout.split("\n").some((l) => {
    const [child, parent] = l.trim().split(/\s+/);
    return child === String(pid) && parent === String(process.pid);
  });
  return seen ? null : NOT_VISIBLE;
}

/** Linux: the driver reads the list from /proc, not from `ps`. */
function procReason(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const ppid = stat.slice(stat.lastIndexOf(")") + 1).trim().split(/\s+/)[1];
    return ppid === String(process.pid) ? null : NOT_VISIBLE;
  } catch {
    return "/proc cannot be read";
  }
}

/**
 * The driver's cleanup probe (`markCheck` in src/run/adapters/process/leftovers.ts; keep the two in step): start a test child and
 * find it in the process list. AGENT_STACK_EVAL_PS is the test seam: that program is run as `ps` on every platform.
 */
function processListReason(platform = process.platform, ps = process.env.AGENT_STACK_EVAL_PS) {
  if (platform !== "darwin" && platform !== "linux") return `platform ${platform} is not supported`;
  const child = spawn("/bin/sleep", ["30"], { stdio: "ignore" });
  child.on("error", () => {});
  try {
    if (child.pid === undefined) return "sleep could not start";
    if (platform === "linux" && !ps) return procReason(child.pid);
    return psReason(ps || "/bin/ps", child.pid);
  } finally {
    child.kill("SIGKILL");
  }
}

/**
 * Refuses when the driver could not clean up processes: every try would stop at gate:cleanup-off.
 * AGENT_STACK_EVAL_PROCESS_PROBE=0 skips the probe: the tests set it (vitest.config.ts), so a stub driver and the
 * fake claude do not depend on the process list of the machine.
 */
export function checkProcessList() {
  if (process.env.AGENT_STACK_EVAL_PROCESS_PROBE === "0") return;
  const reason = processListReason();
  if (reason !== null) {
    refuse(`The process list cannot be read (${reason}), so the driver would stop at gate:cleanup-off: run the evals outside the sandbox.`);
  }
}

/** Every problem of every picked eval task, one line each; an empty list when there is none. Never exits. */
export function checkTasks(tasksDir, picked, runner = false) {
  const problems = [];
  for (const id of picked) {
    if (!ID_PATTERN.test(id)) {
      problems.push(`${tasksDir}/${id}: not a valid eval task id`);
      continue;
    }
    problems.push(...validateTask(id, join(tasksDir, id), runner));
  }
  return problems;
}
