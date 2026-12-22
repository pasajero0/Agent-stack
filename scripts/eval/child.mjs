// Children of the eval runner and how they stop (AC-14, AC-16). Plain Node ESM, built-ins only.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";

const DROPPED_ENV = ["AGENT_STACK_GATE_INPUT", "AGENT_STACK_RUN", "AGENT_STACK_EVAL_TTY"];
const CLI_GRACE_MS = 10_000;
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };

/** `current` is the child that runs; `currentDir` the temp copy of the try that runs; `stopSignal` the signal that came. */
export const state = { current: null, currentDir: null, stopSignal: null };

/** The line hook of the release check: the command of each child, then each line of its output as it comes. */
let childLog = null;

export function setChildLog(fn) {
  childLog = fn;
}

/** Splits the chunks of one stream of a child into lines for the line hook; `end` gives a last line with no newline. */
function lineFeed(hook) {
  const decoder = new StringDecoder("utf8");
  let rest = "";
  return {
    push(chunk) {
      rest += decoder.write(chunk);
      for (let at = rest.indexOf("\n"); at >= 0; at = rest.indexOf("\n")) {
        hook(rest.slice(0, at));
        rest = rest.slice(at + 1);
      }
    },
    end() {
      rest += decoder.end();
      if (rest !== "") hook(rest);
      rest = "";
    },
  };
}

/** The eval runner's env minus the seams of agent-stack and every GIT_* variable, so git never acts on this repo. */
function childEnv() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!DROPPED_ENV.includes(key) && !key.startsWith("GIT_")) env[key] = value;
  }
  return env;
}

/** The process group `pid` has a process: `kill(-pid, 0)` works, or the group belongs to another user (EPERM). */
export function groupAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (e) {
    return e?.code === "EPERM";
  }
}

function killGroup(pid, sig) {
  try {
    process.kill(-pid, sig);
  } catch {
    // The group is gone already.
  }
}

/**
 * Stops a running child as AC-14 says: a `cli` child (agent-stack) gets SIGTERM, and SIGKILL to its group if the group is still
 * alive after its grace time (`graceMs`, 10 s by default); any other child gets SIGKILL to its group. Resolves when
 * the child closed and its group is gone.
 */
function stopChild(c) {
  if (c.stopped === null) {
    c.stopped = new Promise((done) => {
      const pid = c.child.pid;
      let timer = null;
      const finish = () => {
        if (timer !== null) clearTimeout(timer);
        done();
      };
      if (c.kind === "cli") {
        try {
          c.child.kill("SIGTERM");
        } catch {
          // Already gone.
        }
        timer = setTimeout(() => {
          timer = null;
          killGroup(pid, "SIGKILL");
          c.closed.then(finish);
        }, c.graceMs);
        // The child closed: done unless something of its group still runs; then the grace timer decides.
        c.closed.then(() => {
          if (!groupAlive(pid)) finish();
        });
      } else {
        killGroup(pid, "SIGKILL");
        c.closed.then(finish);
      }
    });
  }
  return c.stopped;
}

/**
 * One child: an argv array, no shell, its own process group, stdin ignored. With `deadline` (ms since epoch) the
 * child is stopped when it passes, and the result has `timedOut` true. `graceMs` is the time a `cli` child has
 * between SIGTERM and SIGKILL to its group. After a signal it never resolves: the signal handler ends the call.
 */
export function runChild(cmd, args, cwd, { kind = "other", deadline = null, graceMs = CLI_GRACE_MS } = {}) {
  if (state.stopSignal !== null) return new Promise(() => {});
  if (deadline !== null && Date.now() >= deadline) return Promise.resolve({ code: null, stdout: "", stderr: "", timedOut: true });
  return new Promise((done) => {
    const r = { code: null, stdout: "", stderr: "", timedOut: false };
    let ended = false;
    let entry = null;
    let timer = null;
    const end = () => {
      if (ended || state.stopSignal !== null) return;
      ended = true;
      if (timer !== null) clearTimeout(timer);
      if (state.current === entry) state.current = null;
      done(r);
    };
    let child;
    const hook = childLog;
    if (hook !== null) hook(`$ ${[cmd, ...args].join(" ")}`);
    try {
      child = spawn(cmd, args, { cwd, env: childEnv(), detached: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      r.stderr = String(e);
      end();
      return;
    }
    let closed;
    const closedPromise = new Promise((c) => (closed = c));
    const feeds = hook === null ? null : [lineFeed(hook), lineFeed(hook)];
    const flush = () => feeds?.forEach((f) => f.end());
    child.stdout.on("data", (d) => {
      r.stdout += d;
      feeds?.[0].push(d);
    });
    child.stderr.on("data", (d) => {
      r.stderr += d;
      feeds?.[1].push(d);
    });
    // After a timeout or a `stopCurrent` (`held`) the call ends only when the stop is done: the group is gone.
    const waits = () => r.timedOut || entry?.held === true;
    child.on("error", (e) => {
      r.stderr += String(e);
      flush();
      closed();
      if (!waits()) end();
    });
    child.on("close", (code) => {
      r.code = code;
      flush();
      closed();
      if (!waits()) end();
    });
    if (child.pid === undefined) return;
    entry = { child, kind, closed: closedPromise, stopped: null, graceMs, held: false, end };
    state.current = entry;
    if (deadline !== null) {
      // setTimeout takes at most 2^31-1 ms.
      timer = setTimeout(() => {
        timer = null;
        if (ended) return;
        r.timedOut = true;
        stopChild(entry).then(end);
      }, Math.min(Math.max(deadline - Date.now(), 0), 2 ** 31 - 1));
    }
  });
}

/**
 * Stops the child that runs now, as a signal would; resolves when it closed and its group is gone (at once with none).
 * Its call to `runChild` ends only then, and until then it stays `state.current`, so a signal that comes in between
 * waits for the same group.
 */
export function stopCurrent() {
  const c = state.current;
  if (c === null) return Promise.resolve();
  c.held = true;
  return stopChild(c).then(c.end);
}

/**
 * AC-16: stop the child that runs, remove the temp copy of the try that runs (unless `keep`), exit 128 + n. With
 * `onEnd`, it calls `onEnd(signalName, 128 + n)` in place of the exit, and `onEnd` ends the call.
 */
export function handleSignals(keep, onEnd = null) {
  for (const [sig, num] of Object.entries(SIGNALS)) {
    process.on(sig, () => {
      if (state.stopSignal !== null) return;
      state.stopSignal = sig;
      const c = state.current;
      (c !== null ? stopChild(c) : Promise.resolve()).then(() => {
        if (state.currentDir !== null && !keep) rmSync(state.currentDir, { recursive: true, force: true });
        if (onEnd !== null) onEnd(sig, 128 + num);
        else process.exit(128 + num);
      });
    });
  }
}
